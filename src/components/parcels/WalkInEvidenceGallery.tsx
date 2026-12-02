import { Camera, FileCheck2, ScanLine } from "lucide-react";
import type { WalkInEvidenceView } from "@/lib/walkInEvidence";
import { formatDateTime } from "@/lib/utils";

export default function WalkInEvidenceGallery({ evidence }: { evidence: WalkInEvidenceView[] }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">Scan and photo proof</h3>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Barcode records and private camera images saved during walk-in intake.
          </p>
        </div>
        <FileCheck2 className="h-5 w-5 shrink-0 text-emerald-500" />
      </div>

      {evidence.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
          No scan or photo proof has been recorded for this parcel.
        </p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {evidence.map((item) => (
            <div key={item.id} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
              {item.signedUrl ? (
                <a href={item.signedUrl} target="_blank" rel="noreferrer" className="block bg-slate-100 dark:bg-slate-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.signedUrl} alt="Parcel scan evidence" className="aspect-video w-full object-cover" />
                </a>
              ) : (
                <div className="flex aspect-video items-center justify-center bg-slate-50 text-slate-400 dark:bg-slate-800/60">
                  <ScanLine className="h-8 w-8" />
                </div>
              )}
              <div className="space-y-1 p-3 text-[11px]">
                <p className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
                  {item.evidence_type === "camera_scan" ? <Camera className="h-3.5 w-3.5 text-pink-500" /> : <ScanLine className="h-3.5 w-3.5 text-pink-500" />}
                  {item.evidence_type === "camera_scan" ? "Camera scan image" : "Barcode scan record"}
                </p>
                <p className="text-slate-500 dark:text-slate-400">Method: {item.capture_method}</p>
                {item.scan_reference && <p className="break-all font-mono text-slate-500 dark:text-slate-400">Reference: {item.scan_reference}</p>}
                <p className="text-slate-400">Captured {formatDateTime(item.captured_at)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
