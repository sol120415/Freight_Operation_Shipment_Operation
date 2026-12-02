"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth";
import { runAction, okVoid, fail, type ActionResult } from "@/lib/actions/result";

const assignmentSchema = z.object({ shipmentId: z.string().uuid(), deliveryPersonId: z.string().uuid(), notes: z.string().trim().max(500).optional().default("") });

export async function assignFleetDelivery(input: unknown): Promise<ActionResult> {
  return runAction("fleet.assignDelivery", assignmentSchema, input, async (form) => {
    await requirePermission("fleet.manage");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("assign_fleet_delivery", {
      p_shipment_id: form.shipmentId, p_delivery_person_id: form.deliveryPersonId, p_notes: form.notes || null,
    });
    const result = (data ?? {}) as { ok?: boolean; error?: string };
    if (error || result.ok !== true) return fail(result.error ?? error?.message ?? "Fleet assignment failed");
    revalidatePath("/fleet"); revalidatePath("/parcels"); revalidatePath("/admin/dashboard");
    return okVoid();
  });
}
