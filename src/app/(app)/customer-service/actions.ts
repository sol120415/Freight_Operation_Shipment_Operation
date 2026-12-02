"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth";
import { runAction, okVoid, fail, type ActionResult } from "@/lib/actions/result";

const handoverSchema = z.object({ shipmentId: z.string().uuid(), courierPartnerId: z.string().uuid(), externalTrackingNumber: z.string().trim().min(2, "External tracking number is required").max(120), notes: z.string().trim().max(500).optional().default("") });

export async function recordExternalHandover(input: unknown): Promise<ActionResult> {
  return runAction("customerService.recordExternalHandover", handoverSchema, input, async (form) => {
    await requirePermission("customerService.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("record_external_courier_handover", {
      p_shipment_id: form.shipmentId, p_courier_partner_id: form.courierPartnerId,
      p_external_tracking_number: form.externalTrackingNumber, p_notes: form.notes || null,
    });
    const result = (data ?? {}) as { ok?: boolean; error?: string };
    if (error || result.ok !== true) return fail(result.error ?? error?.message ?? "Courier handover failed");
    revalidatePath("/customer-service"); revalidatePath("/parcels"); revalidatePath("/admin/dashboard");
    return okVoid();
  });
}
