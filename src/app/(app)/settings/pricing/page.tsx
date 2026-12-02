import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/ui/PageHeader";
import RateRulesClient from "./RateRulesClient";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  await requirePermission("pricing.manage");
  const supabase = await createClient();
  const { data } = await supabase.from("shipping_rate_rules").select("*").order("active", { ascending: false }).order("rule_code");
  return <div className="mx-auto max-w-6xl space-y-6"><PageHeader eyebrow="Administration" title="Shipping rate configuration" description="Maintain the rate cards used by the branch booking desk. Historical price snapshots are never recalculated." /><RateRulesClient rules={(data ?? []) as never} /></div>;
}
