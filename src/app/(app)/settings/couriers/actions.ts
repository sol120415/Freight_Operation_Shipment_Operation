"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkPermission } from "@/lib/auth";
import { runAction, okVoid, fail, type ActionResult } from "@/lib/actions/result";

const partnerSchema = z.object({ code: z.string().trim().min(2).max(40), name: z.string().trim().min(2).max(120), apiStatus: z.enum(["manual", "planned", "active"]) });

export async function createCourierPartner(input: unknown): Promise<ActionResult> {
  return runAction("couriers.createPartner", partnerSchema, input, async (form) => {
    const check = await checkPermission("settings.manage"); if ("error" in check) return fail("Only administrators can manage courier partners");
    const supabase = await createClient(); const { error } = await supabase.from("courier_partners").insert({ code: form.code, name: form.name, api_status: form.apiStatus, created_by: check.profile.id });
    if (error) return fail(error.message); revalidatePath("/settings/couriers"); revalidatePath("/customer-service"); return okVoid();
  });
}

export async function toggleCourierPartner(id: string, active: boolean): Promise<ActionResult> {
  const check = await checkPermission("settings.manage"); if ("error" in check) return fail("Only administrators can manage courier partners");
  const supabase = await createClient(); const { error } = await supabase.from("courier_partners").update({ is_active: active }).eq("id", id); if (error) return fail(error.message); revalidatePath("/settings/couriers"); revalidatePath("/customer-service"); return okVoid();
}
