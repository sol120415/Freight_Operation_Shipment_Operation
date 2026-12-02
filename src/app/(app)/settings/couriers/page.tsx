import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/ui/PageHeader";
import CouriersClient from "./CouriersClient";
import type { CourierPartner } from "@/types";

export const dynamic = "force-dynamic";

export default async function CouriersPage() {
  await requirePermission("settings.manage"); const supabase = await createClient(); const { data } = await supabase.from("courier_partners").select("*").order("name");
  return <div className="mx-auto max-w-5xl space-y-6"><PageHeader eyebrow="Administration" title="Courier partners" description="Maintain the partner directory used by Customer Service. Manual tracking is supported now; API integration can be enabled later per partner." /><CouriersClient partners={(data ?? []) as CourierPartner[]} /></div>;
}
