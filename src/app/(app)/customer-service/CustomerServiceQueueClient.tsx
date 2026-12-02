"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { recordExternalHandover } from "./actions";
import type { CourierPartner, Shipment, ShipmentDispatch } from "@/types";

interface Row extends Shipment { dispatch?: ShipmentDispatch | null }

export default function CustomerServiceQueueClient({ rows, partners }: { rows: Row[]; partners: CourierPartner[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [partner, setPartner] = useState<Record<string, string>>({});
  async function handover(row: Shipment) {
    const partnerId = partner[row.id]; const trackingNumber = tracking[row.id]?.trim();
    if (!partnerId || !trackingNumber) return;
    setPending(row.id); setError(null);
    const result = await recordExternalHandover({ shipmentId: row.id, courierPartnerId: partnerId, externalTrackingNumber: trackingNumber });
    setPending(null);
    if (!result.ok) setError(result.error ?? "Handover failed"); else window.location.reload();
  }
  return <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="border-b border-slate-100 p-5 dark:border-slate-800"><h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">External courier queue</h2><p className="mt-1 text-[11px] text-slate-500">Choose a partner and record the courier tracking number. API connections can be added later without changing this workflow.</p></div>{error && <p className="px-5 pt-4 text-[11px] text-rose-600">{error}</p>}{rows.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No Customer Service shipments are waiting.</p> : <div className="divide-y divide-slate-100 dark:divide-slate-800">{rows.map((row) => <div key={row.id} className="grid gap-3 p-5 lg:grid-cols-[1fr_1.1fr_260px] lg:items-center"><div><p className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">{row.tracking_number ?? row.reference}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{row.consignee} · {row.recipient_phone ?? "No phone"}</p><p className="mt-1 text-[11px] text-slate-500">{row.destination}</p></div><div className="text-[11px] text-slate-500"><p>Workflow: <span className="font-semibold text-slate-700 dark:text-slate-200">{row.workflow_state}</span></p><p>Handoff queue: <span className="font-semibold text-slate-700 dark:text-slate-200">{row.dispatch?.dispatch_status ?? "not queued"}</span></p><p>Fee: ₱{Number(row.shipping_fee ?? 0).toFixed(2)} · {Number(row.weight_kg).toFixed(2)} kg</p></div><div className="space-y-2"><select value={partner[row.id] ?? ""} onChange={(event) => setPartner((current) => ({ ...current, [row.id]: event.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"><option value="">Select courier…</option>{partners.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input value={tracking[row.id] ?? ""} onChange={(event) => setTracking((current) => ({ ...current, [row.id]: event.target.value }))} className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" placeholder="External tracking number" /><button type="button" disabled={pending === row.id || !partner[row.id] || !tracking[row.id]?.trim()} onClick={() => void handover(row)} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-pink-600 px-2.5 py-2 text-[11px] font-bold text-white disabled:opacity-50">{pending === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Record handover</button></div></div>)}</div>}</div>;
}
