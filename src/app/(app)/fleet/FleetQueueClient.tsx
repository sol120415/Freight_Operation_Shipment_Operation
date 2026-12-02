"use client";

import { useState } from "react";
import { Loader2, Truck } from "lucide-react";
import { assignFleetDelivery } from "./actions";
import type { FleetAssignment, Shipment, ShipmentDispatch } from "@/types";

interface Row extends Shipment { assignment?: FleetAssignment | null; dispatch?: ShipmentDispatch | null }

export default function FleetQueueClient({ rows, personnel }: { rows: Row[]; personnel: { id: string; full_name: string | null; email: string | null }[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function assign(row: Row, deliveryPersonId: string) {
    if (!deliveryPersonId) return;
    setPending(row.id); setError(null);
    const result = await assignFleetDelivery({ shipmentId: row.id, deliveryPersonId });
    setPending(null);
    if (!result.ok) setError(result.error ?? "Assignment failed"); else window.location.reload();
  }
  return <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="border-b border-slate-100 p-5 dark:border-slate-800"><h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Manila fleet queue</h2><p className="mt-1 text-[11px] text-slate-500">Only shipments routed by the configured coverage rules appear here.</p></div>
    {error && <p className="px-5 pt-4 text-[11px] text-rose-600">{error}</p>}
    {rows.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No Fleet Operations shipments are waiting.</p> : <div className="divide-y divide-slate-100 dark:divide-slate-800">{rows.map((row) => <div key={row.id} className="grid gap-3 p-5 lg:grid-cols-[1fr_1.2fr_220px] lg:items-center"><div><p className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">{row.tracking_number ?? row.reference}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{row.consignee} · {row.recipient_phone ?? "No phone"}</p><p className="mt-1 text-[11px] text-slate-500">{row.destination}</p></div><div className="text-[11px] text-slate-500"><p>Workflow: <span className="font-semibold text-slate-700 dark:text-slate-200">{row.workflow_state}</span></p><p>Handoff queue: <span className="font-semibold text-slate-700 dark:text-slate-200">{row.dispatch?.dispatch_status ?? "not queued"}</span></p><p>Fee: ₱{Number(row.shipping_fee ?? 0).toFixed(2)} · {Number(row.weight_kg).toFixed(2)} kg</p></div><div><label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Delivery personnel</label><select disabled={pending === row.id} value={row.assignment?.delivery_person_id ?? ""} onChange={(event) => void assign(row, event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"><option value="">Assign person…</option>{personnel.map((person) => <option key={person.id} value={person.id}>{person.full_name ?? person.email ?? "Fleet user"}</option>)}</select>{pending === row.id && <Loader2 className="mt-1 h-3.5 w-3.5 animate-spin text-pink-500" />}</div></div>)}</div>}
  </div>;
}
