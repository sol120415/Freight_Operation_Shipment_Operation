import { Truck } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { listFleetPersonnel, listWalkInQueue } from "@/lib/repos/walkIn";
import PageHeader from "@/components/ui/PageHeader";
import FleetQueueClient from "./FleetQueueClient";

export const dynamic = "force-dynamic";

export default async function FleetPage() {
  await requirePermission("fleet.manage");
  const [rows, personnel] = await Promise.all([listWalkInQueue("Fleet Operations"), listFleetPersonnel()]);
  return <div className="mx-auto max-w-7xl space-y-6"><PageHeader eyebrow="Internal delivery department" title="Fleet Operations" description="Assign and dispatch parcels covered by Airship Express Manila service coverage." actions={<span className="inline-flex items-center gap-1.5 rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-bold text-pink-700 dark:border-pink-900 dark:bg-pink-950/30 dark:text-pink-300"><Truck className="h-3.5 w-3.5" /> {rows.length} in queue</span>} /><FleetQueueClient rows={rows} personnel={personnel} /></div>;
}
