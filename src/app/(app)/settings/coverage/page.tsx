import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/ui/PageHeader";
import CoverageRulesClient from "./CoverageRulesClient";

export const dynamic = "force-dynamic";

export default async function CoveragePage() {
  await requirePermission("coverage.manage");
  const supabase = await createClient(); const { data } = await supabase.from("service_coverage_rules").select("*").order("active", { ascending: false }).order("priority");
  return <div className="mx-auto max-w-6xl space-y-6"><PageHeader eyebrow="Administration" title="Destination coverage" description="Maintain the destinations handled by Fleet Operations. All other verified destinations route to Customer Service; incomplete destinations go to manual review." /><CoverageRulesClient rules={(data ?? []) as never} /></div>;
}
