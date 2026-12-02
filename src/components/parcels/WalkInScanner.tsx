"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ScanLine } from "lucide-react";
import { isDuplicateScan } from "@/lib/walkInBooking";

type Detector = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> };
type DetectorConstructor = new (options?: { formats?: string[] }) => Detector;

declare global {
  interface Window {
    BarcodeDetector?: DetectorConstructor;
  }
}

export default function WalkInScanner({
  onDetected,
  lastReference,
}: {
  onDetected: (value: string, evidenceImageDataUrl: string | null) => void;
  lastReference: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => () => stopCamera(), []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage("This device does not provide a camera. Use the physical scanner field instead.");
      return;
    }
    if (!window.BarcodeDetector) {
      setMessage("Camera barcode detection is not supported by this browser. Use the physical scanner field instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setActive(true);
      setMessage("Point the camera at the parcel barcode or QR code.");
      runningRef.current = true;
      void detectLoop();
    } catch {
      setMessage("Camera permission was denied or the camera is unavailable.");
    }
  }

  function stopCamera() {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
  }

  async function detectLoop() {
    const DetectorClass = window.BarcodeDetector;
    if (!DetectorClass || !videoRef.current) return;
    const detector = new DetectorClass({ formats: ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e"] });
    while (runningRef.current && videoRef.current) {
      try {
        const results = await detector.detect(videoRef.current);
        const value = results.find((result) => result.rawValue?.trim())?.rawValue?.trim();
        if (value && !isDuplicateScan(lastReference, value)) {
          const evidenceImageDataUrl = captureFrame(videoRef.current);
          onDetected(value, evidenceImageDataUrl);
          setMessage(evidenceImageDataUrl ? `Scanned and evidence captured: ${value}` : `Scanned: ${value}`);
          stopCamera();
          return;
        }
      } catch {
        // Keep the preview alive; a frame without a readable code is normal.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {active ? <Camera className="w-4 h-4 text-emerald-500" /> : <ScanLine className="w-4 h-4 text-pink-500" />}
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Camera scanner</span>
        </div>
        <button
          type="button"
          onClick={active ? stopCamera : startCamera}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-[11px] font-bold hover:bg-white dark:hover:bg-slate-700"
        >
          {active ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
          {active ? "Stop camera" : "Start camera"}
        </button>
      </div>
      {active && <video ref={videoRef} muted playsInline className="aspect-video w-full rounded-lg bg-black object-cover" aria-label="Live parcel barcode preview" />}
      {message && <p className="text-[11px] text-slate-500 dark:text-slate-400" aria-live="polite">{message}</p>}
    </div>
  );
}

function captureFrame(video: HTMLVideoElement | null): string | null {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
  const maxWidth = 1280;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.78);
}
