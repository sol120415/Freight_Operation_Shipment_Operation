import "server-only";

import { randomUUID, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { createAdminClient } from "@/lib/supabase/admin";
import type { WalkInEvidence } from "@/types";
import type { ScanMethod } from "@/lib/walkInBooking";

export const WALK_IN_EVIDENCE_BUCKET = "parcel-evidence";
const MAX_IMAGE_BYTES = 1_500_000;

type ParsedEvidenceImage = {
  bytes: Buffer;
  mimeType: "image/jpeg" | "image/jpg" | "image/png";
  extension: "jpg" | "png";
};

export type SaveWalkInEvidenceInput = {
  shipmentId: string;
  transactionId: string;
  scanReference: string | null;
  captureMethod: ScanMethod;
  capturedBy: string;
  imageDataUrl?: string | null;
};

export type WalkInEvidenceView = WalkInEvidence & {
  signedUrl: string | null;
};

/**
 * Store the scan audit record and, for camera scans, the captured frame.
 * The bucket is private; only short-lived signed URLs are returned to staff.
 */
export async function saveWalkInEvidence(
  input: SaveWalkInEvidenceInput,
): Promise<{ id: string; imageStored: boolean }> {
  const admin = createAdminClient();
  const parsedImage = input.imageDataUrl
    ? parseEvidenceImageDataUrl(input.imageDataUrl)
    : null;

  let storagePath: string | null = null;
  let mimeType: string | null = null;
  let fileSize: number | null = null;
  let sha256: string | null = null;

  if (parsedImage) {
    storagePath = `${input.shipmentId}/${input.transactionId}/${Date.now()}-${randomUUID()}.${parsedImage.extension}`;
    mimeType = parsedImage.mimeType;
    fileSize = parsedImage.bytes.byteLength;
    sha256 = createHash("sha256").update(parsedImage.bytes).digest("hex");

    const { error: uploadError } = await admin.storage
      .from(WALK_IN_EVIDENCE_BUCKET)
      .upload(storagePath, parsedImage.bytes, {
        contentType: parsedImage.mimeType,
        cacheControl: "31536000",
        upsert: false,
      });
    if (uploadError) throw new Error(`Evidence image upload failed: ${uploadError.message}`);
  }

  const { data, error } = await admin
    .from("walk_in_evidence")
    .insert({
      shipment_id: input.shipmentId,
      transaction_id: input.transactionId,
      evidence_type: parsedImage ? "camera_scan" : "scan_payload",
      capture_method: input.captureMethod,
      scan_reference: input.scanReference,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size: fileSize,
      sha256,
      metadata: {
        source: parsedImage ? "walk_in_camera_frame" : "walk_in_scan_record",
      },
      captured_by: input.capturedBy,
    })
    .select("id")
    .single();

  if (error || !data) {
    if (storagePath) {
      await admin.storage.from(WALK_IN_EVIDENCE_BUCKET).remove([storagePath]);
    }
    throw new Error(`Evidence record failed: ${error?.message ?? "No evidence row returned"}`);
  }

  return { id: data.id, imageStored: Boolean(storagePath) };
}

/** Load evidence for a parcel and turn private paths into short-lived URLs. */
export async function listWalkInEvidence(shipmentId: string): Promise<WalkInEvidenceView[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("walk_in_evidence")
    .select("*")
    .eq("shipment_id", shipmentId)
    .order("captured_at", { ascending: false });

  if (error) throw new Error(`Evidence lookup failed: ${error.message}`);

  return Promise.all(
    (data ?? []).map(async (row) => {
      if (!row.storage_path) return { ...row, signedUrl: null };
      const { data: signed, error: signedError } = await admin.storage
        .from(WALK_IN_EVIDENCE_BUCKET)
        .createSignedUrl(row.storage_path, 900);
      return { ...row, signedUrl: signedError ? null : signed?.signedUrl ?? null };
    }),
  );
}

export function parseEvidenceImageDataUrl(dataUrl: string): ParsedEvidenceImage {
  const match = /^data:(image\/(?:jpeg|jpg|png));base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!match) throw new Error("Evidence image must be a base64 JPEG or PNG");

  const mimeType = match[1] as ParsedEvidenceImage["mimeType"];
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Evidence image must be between 1 byte and 1.5 MB");
  }

  return {
    bytes,
    mimeType,
    extension: mimeType === "image/png" ? "png" : "jpg",
  };
}
