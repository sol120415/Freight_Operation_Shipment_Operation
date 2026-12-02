import { Handshake } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { listCourierPartners, listWalkInQueue } from "@/lib/repos/walkIn";
import PageHeader from "@/components/ui/PageHeader";
import CustomerServiceQueueClient from "./CustomerServiceQueueClient";

export const dynamic = "force-dynamic";

export default async function CustomerServicePage() {
  await requirePermission("customerService.manage");
  const [rows, partners] = await Promise.all([listWalkInQueue("Customer Service"), listCourierPartners()]);
  return <div className="mx-auto max-w-7xl space-y-6"><PageHeader eyebrow="External delivery department" title="Customer Service" description="Coordinate shipments outside internal coverage with approved courier partners and keep the handover auditable." actions={<span className="inline-flex items-center gap-1.5 rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-bold text-pink-700 dark:border-pink-900 dark:bg-pink-950/30 dark:text-pink-300"><Handshake className="h-3.5 w-3.5" /> {rows.length} pending</span>} /><CustomerServiceQueueClient rows={rows} partners={partners} /></div>;
}
