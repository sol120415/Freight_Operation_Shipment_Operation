"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkPermission } from "@/lib/auth";
import { runAction, okVoid, fail, type ActionResult } from "@/lib/actions/result";

const rateSchema = z.object({
  ruleCode: z.string().trim().min(2).max(60), ruleName: z.string().trim().min(2).max(160), serviceType: z.string().trim().min(2).max(40), destinationZone: z.string().trim().min(1).max(40),
  baseRate: z.number().nonnegative(), includedWeightKg: z.number().positive(), additionalRatePerKg: z.number().nonnegative(), volumetricDivisor: z.number().positive(), weightRoundingKg: z.number().positive(), surchargeAmount: z.number().nonnegative(), specialHandlingFee: z.number().nonnegative(),
});

export async function createRateRule(input: unknown): Promise<ActionResult> {
  return runAction("pricing.createRateRule", rateSchema, input, async (form) => {
    const check = await checkPermission("pricing.manage"); if ("error" in check) return fail("Only administrators can manage pricing rules");
    const supabase = await createClient();
    const { error } = await supabase.from("shipping_rate_rules").insert({ rule_code: form.ruleCode, rule_name: form.ruleName, service_type: form.serviceType, destination_zone: form.destinationZone, base_rate: form.baseRate, included_weight_kg: form.includedWeightKg, additional_rate_per_kg: form.additionalRatePerKg, volumetric_divisor: form.volumetricDivisor, weight_rounding_kg: form.weightRoundingKg, surcharge_amount: form.surchargeAmount, special_handling_fee: form.specialHandlingFee, created_by: check.profile.id });
    if (error) return fail(error.message); revalidatePath("/settings/pricing"); return okVoid();
  });
}

export async function toggleRateRule(id: string, active: boolean): Promise<ActionResult> {
  const check = await checkPermission("pricing.manage"); if ("error" in check) return fail("Only administrators can manage pricing rules");
  const supabase = await createClient(); const { error } = await supabase.from("shipping_rate_rules").update({ active }).eq("id", id);
  if (error) return fail(error.message); revalidatePath("/settings/pricing"); return okVoid();
}
