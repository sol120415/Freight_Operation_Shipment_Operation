"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";
import { runAction, ok, okVoid, fail, type ActionResult } from "@/lib/actions/result";
import { cancelBookingSchema, walkInBookingSchema } from "@/lib/validation/schemas";
import { serverLog } from "@/lib/server/log";
import type { ShippingQuote, WalkInBookingResult } from "@/lib/walkInBooking";
import { saveWalkInEvidence } from "@/lib/walkInEvidence";

const scanLookupSchema = z.object({ scanReference: z.string().trim().min(1).max(240) });
const quoteSchema = z.object({
  serviceType: z.string().trim().min(1).max(40),
  destinationZone: z.string().trim().min(1).max(40),
  weightKg: z.number().positive(),
  lengthCm: z.number().positive().nullable().optional(),
  widthCm: z.number().positive().nullable().optional(),
  heightCm: z.number().positive().nullable().optional(),
  specialHandling: z.boolean().default(false),
});

export async function lookupParcelByScan(input: unknown): Promise<ActionResult<Record<string, unknown>>> {
  return runAction("booking.lookupParcelByScan", scanLookupSchema, input, async (form) => {
    await requirePermission("walkin.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("lookup_parcel_by_scan", { p_scan_reference: form.scanReference });
    if (error) return fail(error.message);
    const result = (data ?? {}) as Record<string, unknown>;
    return result.ok === false ? fail(String(result.error ?? "Parcel lookup failed")) : ok(result);
  });
}

export async function previewWalkInQuote(input: unknown): Promise<ActionResult<ShippingQuote>> {
  return runAction("booking.previewWalkInQuote", quoteSchema, input, async (form) => {
    await requirePermission("walkin.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("calculate_shipping_quote", {
      p_service_type: form.serviceType,
      p_destination_zone: form.destinationZone,
      p_weight_kg: form.weightKg,
      p_length_cm: form.lengthCm ?? null,
      p_width_cm: form.widthCm ?? null,
      p_height_cm: form.heightCm ?? null,
      p_special_handling: form.specialHandling,
    });
    const result = (data ?? {}) as ShippingQuote & { ok?: boolean; error?: string };
    if (error || result.ok === false || result.total_shipping_fee === undefined) {
      return fail(result.error ?? error?.message ?? "No active pricing rule is available for this shipment");
    }
    return ok(result);
  });
}

export async function createWalkInBooking(input: unknown): Promise<ActionResult<WalkInBookingResult>> {
  return runAction("booking.createWalkInBooking", walkInBookingSchema, input, async (form) => {
    const profile = await requirePermission("walkin.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_walk_in_transaction", {
      p_idempotency_key: form.idempotencyKey,
      p_branch_id: form.branchId ?? null,
      p_branch_name: form.branchName,
      p_scan_reference: form.scanReference || null,
      p_scan_method: form.scanMethod,
      p_existing_shipment_id: form.existingShipmentId ?? null,
      p_shipper_name: form.shipperName,
      p_origin_address: form.originAddress,
      p_consignee: form.consignee,
      p_recipient_phone: form.recipientPhone,
      p_destination: form.destination,
      p_address_line_1: form.addressLine1,
      p_address_line_2: form.addressLine2 || null,
      p_barangay: form.barangay || null,
      p_city_municipality: form.cityMunicipality || null,
      p_city_identifier: form.cityIdentifier || null,
      p_province_or_region: form.provinceOrRegion || null,
      p_region_identifier: form.regionIdentifier || null,
      p_postal_code: form.postalCode || null,
      p_description: form.description || null,
      p_weight_kg: form.weightKg,
      p_length_cm: form.lengthCm ?? null,
      p_width_cm: form.widthCm ?? null,
      p_height_cm: form.heightCm ?? null,
      p_service_type: form.serviceType,
      p_destination_zone: form.destinationZone,
      p_special_handling: form.specialHandling,
      p_payment_method: form.paymentMethod,
      p_payment_status: form.paymentStatus,
      p_notes: form.notes || null,
    });
    const result = (data ?? {}) as unknown as WalkInBookingResult & { ok?: boolean; error?: string };
    if (error || result.ok !== true || !result.shipment_id || !result.transaction_reference) {
      return fail(result.error ?? error?.message ?? "Walk-in transaction could not be saved");
    }
    let evidenceStored = false;
    let evidenceError: string | null = null;
    if (form.scanReference || form.evidenceImageDataUrl) {
      try {
        await saveWalkInEvidence({
          shipmentId: result.shipment_id,
          transactionId: result.transaction_id,
          scanReference: form.scanReference || null,
          captureMethod: form.scanMethod,
          capturedBy: profile.id,
          imageDataUrl: form.evidenceImageDataUrl,
        });
        evidenceStored = true;
      } catch (e) {
        evidenceError = "The transaction was saved, but the scan proof could not be stored.";
        serverLog.warn("booking.storeWalkInEvidence", {
          transaction: result.transaction_reference,
          actor: profile.id,
          err: e instanceof Error ? e.message : "Unknown evidence error",
        });
      }
    }

    serverLog.info("booking.createWalkInBooking", { transaction: result.transaction_reference, actor: profile.id, evidenceStored });
    revalidatePath("/booking");
    revalidatePath("/fleet");
    revalidatePath("/customer-service");
    revalidatePath("/admin/dashboard");
    return ok({ ...result, evidence_stored: evidenceStored, evidence_error: evidenceError });
  });
}

/**
 * Create a booking through the shared database operation. The database
 * generates identifiers and records the first tracking event atomically.
 */
export async function createBooking(
  _input: unknown,
): Promise<ActionResult<{ reference: string; shipmentId: string }>> {
  return fail("Online booking is disabled. Use the branch walk-in booking desk.");
}

/** Cancel a parcel with a required reason. */
export async function cancelBooking(
  shipmentId: string,
  cancelReason: string,
): Promise<ActionResult> {
  return runAction("booking.cancelBooking", cancelBookingSchema, {
    shipmentId,
    cancelReason,
  }, async ({ cancelReason: reason }) => {
    await requirePermission("bookings.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_parcel_status", {
      p_parcel_id: shipmentId,
      p_status: "Cancelled",
      p_description: reason,
    });
    const result = data as { ok: boolean; error?: string } | null;
    if (error || !result?.ok) return fail(result?.error ?? error?.message ?? "Cancellation failed");
    revalidatePath("/booking");
    revalidatePath("/dashboard");
    return okVoid();
  });
}

/** Archive (soft-delete) a parcel to declutter the active list. */
export async function archiveBooking(shipmentId: string): Promise<ActionResult> {
  return runAction(
    "booking.archiveBooking",
    z.object({ shipmentId: z.string().uuid() }),
    { shipmentId },
    async () => {
      await requirePermission("bookings.manage");
      const supabase = await createClient();
      const { data, error } = await supabase.rpc("update_parcel_status", {
        p_parcel_id: shipmentId,
        p_status: "Archived",
        p_description: "Booking archived after completion or cancellation",
      });
      const result = data as { ok: boolean; error?: string } | null;
      if (error || !result?.ok) {
        return fail(result?.error ?? error?.message ?? "Archiving failed");
      }
      revalidatePath("/booking");
      revalidatePath("/dashboard");
      return okVoid();
    },
  );
}
