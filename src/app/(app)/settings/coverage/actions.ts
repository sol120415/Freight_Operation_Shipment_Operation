"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { checkPermission } from "@/lib/auth";
import { runAction, okVoid, fail, type ActionResult } from "@/lib/actions/result";

const coverageSchema = z.object({ ruleCode: z.string().trim().min(2).max(60), ruleName: z.string().trim().min(2).max(160), cityIdentifier: z.string().trim().min(2).max(120), regionIdentifier: z.string().trim().min(2).max(120), assignedDepartment: z.enum(["Fleet Operations", "Customer Service", "Manual Destination Review"]), priority: z.number().int().positive() });

export async function createCoverageRule(input: unknown): Promise<ActionResult> {
  return runAction("coverage.createRule", coverageSchema, input, async (form) => {
    const check = await checkPermission("coverage.manage"); if ("error" in check) return fail("Only administrators can manage coverage");
    const supabase = await createClient(); const { error } = await supabase.from("service_coverage_rules").insert({ rule_code: form.ruleCode, rule_name: form.ruleName, city_identifier: form.cityIdentifier, region_identifier: form.regionIdentifier, assigned_department: form.assignedDepartment, priority: form.priority, created_by: check.profile.id });
    if (error) return fail(error.message); revalidatePath("/settings/coverage"); return okVoid();
  });
}

export async function toggleCoverageRule(id: string, active: boolean): Promise<ActionResult> {
  const check = await checkPermission("coverage.manage"); if ("error" in check) return fail("Only administrators can manage coverage");
  const supabase = await createClient(); const { error } = await supabase.from("service_coverage_rules").update({ active }).eq("id", id); if (error) return fail(error.message); revalidatePath("/settings/coverage"); return okVoid();
}
