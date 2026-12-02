"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, PackagePlus, ScanLine, Search } from "lucide-react";
import WalkInScanner from "@/components/parcels/WalkInScanner";
import { createWalkInBooking, lookupParcelByScan, previewWalkInQuote } from "./actions";
import { isDuplicateScan, parseScanValue, type ScanMethod, type ShippingQuote, type WalkInBookingResult } from "@/lib/walkInBooking";
import type { Hub } from "@/types";

interface FormState {
  branchId: string | null; branchName: string; scanReference: string; scanMethod: ScanMethod; evidenceImageDataUrl: string | null; existingShipmentId: string | null;
  shipperName: string; originAddress: string; consignee: string; recipientPhone: string; destination: string; addressLine1: string; addressLine2: string; barangay: string;
  cityMunicipality: string; cityIdentifier: string; provinceOrRegion: string; regionIdentifier: string; postalCode: string;
  description: string; weightKg: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  serviceType: string; destinationZone: string; specialHandling: boolean;
  paymentMethod: "cash" | "gcash" | "card" | "bank_transfer" | "unpaid"; paymentStatus: "pending" | "paid"; notes: string;
}

function emptyForm(branch?: Hub): FormState {
  return { branchId: branch?.id ?? null, branchName: branch?.name ?? "Main Branch", scanReference: "", scanMethod: "manual", evidenceImageDataUrl: null, existingShipmentId: null,
    shipperName: "", originAddress: "", consignee: "", recipientPhone: "", destination: "", addressLine1: "", addressLine2: "", barangay: "", cityMunicipality: "", cityIdentifier: "",
    provinceOrRegion: "", regionIdentifier: "", postalCode: "", description: "", weightKg: 0, lengthCm: null, widthCm: null, heightCm: null,
    serviceType: "Standard", destinationZone: "DEFAULT", specialHandling: false, paymentMethod: "cash", paymentStatus: "paid", notes: "" };
}

export default function BookingForm({ branches }: { branches: Hub[] }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => emptyForm(branches[0]));
  const [scanInput, setScanInput] = useState("");
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<ShippingQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ result: WalkInBookingResult; shipperName: string; consignee: string; branchName: string; paymentMethod: string } | null>(null);
  const requestKey = useRef("");

  useEffect(() => {
    if (!receipt) return;
    const timer = window.setTimeout(() => window.print(), 200);
    return () => window.clearTimeout(timer);
  }, [receipt]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setQuote(null); setForm((current) => ({ ...current, [key]: value }));
  }

  async function processScan(rawValue: string, method: ScanMethod, evidenceImageDataUrl: string | null = null) {
    const parsed = parseScanValue(rawValue); const reference = parsed.trackingReference ?? parsed.rawValue;
    if (!reference || isDuplicateScan(lastScan, reference)) { setScanMessage("That parcel was already scanned. Scan a different parcel."); return; }
    setLastScan(reference); setScanInput(""); setScanMessage("Reading parcel information…"); setError(null);
    setForm((current) => ({ ...current, scanReference: parsed.rawValue, scanMethod: method, evidenceImageDataUrl: evidenceImageDataUrl ?? current.evidenceImageDataUrl, shipperName: parsed.shipperName ?? current.shipperName,
      originAddress: parsed.originAddress ?? current.originAddress, consignee: parsed.consignee ?? current.consignee,
      recipientPhone: parsed.recipientPhone ?? current.recipientPhone, destination: parsed.destination ?? current.destination,
      addressLine1: parsed.addressLine1 ?? current.addressLine1, addressLine2: parsed.addressLine2 ?? current.addressLine2,
      barangay: parsed.barangay ?? current.barangay, cityMunicipality: parsed.cityMunicipality ?? current.cityMunicipality,
      cityIdentifier: parsed.cityIdentifier ?? current.cityIdentifier, provinceOrRegion: parsed.provinceOrRegion ?? current.provinceOrRegion,
      regionIdentifier: parsed.regionIdentifier ?? current.regionIdentifier, postalCode: parsed.postalCode ?? current.postalCode,
      description: parsed.description ?? current.description, weightKg: parsed.weightKg ?? current.weightKg, lengthCm: parsed.lengthCm ?? current.lengthCm,
      widthCm: parsed.widthCm ?? current.widthCm, heightCm: parsed.heightCm ?? current.heightCm, serviceType: parsed.serviceType ?? current.serviceType,
      existingShipmentId: null }));
    const result = await lookupParcelByScan({ scanReference: reference });
    if (!result.ok) { setScanMessage(result.error ?? "Parcel lookup failed. Complete the details manually."); return; }
    const data = result.value;
    if (data.found !== true) { setScanMessage("No existing shipment was found. Complete the manual registration fields before confirming."); return; }
    setForm((current) => ({ ...current, existingShipmentId: String(data.shipment_id), shipperName: String(data.shipper ?? current.shipperName),
      originAddress: String(data.origin ?? current.originAddress), consignee: String(data.consignee ?? current.consignee),
      recipientPhone: String(data.recipient_phone ?? current.recipientPhone), destination: String(data.destination ?? current.destination),
      description: String(data.description ?? current.description), weightKg: Number(data.weight_kg ?? current.weightKg), serviceType: String(data.service_type ?? current.serviceType) }));
    setScanMessage(`Existing parcel ${String(data.reference ?? reference)} loaded. Verify and edit the details before confirming.`);
  }

  async function preview() {
    setBusy(true); setError(null);
    const result = await previewWalkInQuote({ serviceType: form.serviceType, destinationZone: form.destinationZone, weightKg: form.weightKg,
      lengthCm: form.lengthCm, widthCm: form.widthCm, heightCm: form.heightCm, specialHandling: form.specialHandling });
    setBusy(false);
    if (!result.ok) { setQuote(null); setError(result.error ?? "No active pricing rule is available for this shipment."); return false; }
    setQuote(result.value); return true;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError(null); setSuccess(null); setReceipt(null);
    if (!quote && !(await preview())) return;
    setBusy(true); if (!requestKey.current) requestKey.current = crypto.randomUUID();
    const result = await createWalkInBooking({ ...form, idempotencyKey: requestKey.current });
    setBusy(false);
    if (!result.ok) { setError(result.error ?? "Walk-in booking failed"); return; }
    setReceipt({ result: result.value, shipperName: form.shipperName, consignee: form.consignee, branchName: form.branchName, paymentMethod: form.paymentMethod });
    const proofMessage = form.scanReference
      ? result.value.evidence_stored
        ? " Scan proof saved."
        : " Warning: the transaction was saved, but scan proof could not be stored."
      : "";
    setSuccess(`Transaction ${result.value.transaction_reference} saved. Receipt ${result.value.receipt_reference ?? "pending payment"}. Tracking: ${result.value.tracking_number ?? result.value.reference}.${proofMessage}`);
    requestKey.current = ""; setQuote(null); setLastScan(null); setScanMessage(null); setForm(emptyForm(branches[0])); router.refresh();
  }

  const field = "w-full rounded-lg border border-slate-200 dark:border-slate-700 dark:bg-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500";
  const label = "mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300";
  const canContinue = Boolean(form.consignee.trim() && form.recipientPhone.trim() && form.addressLine1.trim() && form.destination.trim() && form.weightKg > 0);

  return <><form onSubmit={submit} className="print:hidden space-y-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
    <div className="flex items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-slate-100"><PackagePlus className="h-4 w-4 text-pink-500" /> Walk-in parcel registration</h2><p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">The branch employee owns this transaction. Scanned values are only suggestions and remain editable.</p></div><div className="rounded-lg bg-pink-50 px-2.5 py-1 text-[10px] font-bold text-pink-700 dark:bg-pink-950/40 dark:text-pink-300">BRANCH ONLY</div></div>
    <div className="grid gap-3 sm:grid-cols-2"><div><label className={label}>Branch *</label>{branches.length ? <select className={field} value={form.branchId ?? ""} onChange={(event) => { const branch = branches.find((item) => item.id === event.target.value); set("branchId", branch?.id ?? null); set("branchName", branch?.name ?? "Main Branch"); }}><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select> : <input className={field} value={form.branchName} onChange={(event) => set("branchName", event.target.value)} />}</div><div><label className={label}>Destination zone *</label><input className={field} value={form.destinationZone} onChange={(event) => set("destinationZone", event.target.value.toUpperCase())} placeholder="DEFAULT" /></div></div>
    <div className="grid gap-3 lg:grid-cols-2"><WalkInScanner onDetected={(value, evidenceImageDataUrl) => void processScan(value, "camera", evidenceImageDataUrl)} lastReference={lastScan} /><div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"><label className={label}><span className="inline-flex items-center gap-1.5"><ScanLine className="h-3.5 w-3.5 text-pink-500" /> Physical barcode scanner</span></label><input autoFocus className={field} value={scanInput} onChange={(event) => setScanInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void processScan(scanInput, "physical"); } }} placeholder="Scan here; press Enter" aria-label="Physical barcode scanner input" /><button type="button" onClick={() => void processScan(scanInput, "physical")} disabled={!scanInput.trim() || busy} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 dark:border-slate-600"><Search className="h-3.5 w-3.5" /> Read reference</button>{scanMessage && <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" aria-live="polite">{scanMessage}</p>}</div></div>
    <div className="grid gap-3 md:grid-cols-2"><div><label className={label}>Sender / seller name *</label><input className={field} required value={form.shipperName} onChange={(event) => set("shipperName", event.target.value)} placeholder="Customer or seller name" /></div><div><label className={label}>Sender address *</label><input className={field} required value={form.originAddress} onChange={(event) => set("originAddress", event.target.value)} placeholder="Where the parcel came from" /></div><div><label className={label}>Recipient full name *</label><input className={field} required value={form.consignee} onChange={(event) => set("consignee", event.target.value)} /></div><div><label className={label}>Contact number *</label><input className={field} required value={form.recipientPhone} onChange={(event) => set("recipientPhone", event.target.value)} placeholder="09XXXXXXXXX" /></div><div className="md:col-span-2"><label className={label}>Complete destination address *</label><input className={field} required value={form.addressLine1} onChange={(event) => set("addressLine1", event.target.value)} placeholder="House number, street, building" /></div><div><label className={label}>Address line 2</label><input className={field} value={form.addressLine2} onChange={(event) => set("addressLine2", event.target.value)} /></div><div><label className={label}>Barangay</label><input className={field} value={form.barangay} onChange={(event) => set("barangay", event.target.value)} /></div><div><label className={label}>City / municipality</label><input className={field} value={form.cityMunicipality} onChange={(event) => set("cityMunicipality", event.target.value)} /></div><div><label className={label}>City identifier</label><input className={field} value={form.cityIdentifier} onChange={(event) => set("cityIdentifier", event.target.value)} placeholder="MANILA_CITY" /></div><div><label className={label}>Province / region</label><input className={field} value={form.provinceOrRegion} onChange={(event) => set("provinceOrRegion", event.target.value)} /></div><div><label className={label}>Region identifier</label><input className={field} value={form.regionIdentifier} onChange={(event) => set("regionIdentifier", event.target.value)} placeholder="NCR" /></div><div><label className={label}>Postal code</label><input className={field} value={form.postalCode} onChange={(event) => set("postalCode", event.target.value)} /></div><div><label className={label}>Parcel description</label><input className={field} value={form.description} onChange={(event) => set("description", event.target.value)} /></div></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div><label className={label}>Weight (kg) *</label><input type="number" min="0.01" step="0.01" required className={field} value={form.weightKg || ""} onChange={(event) => set("weightKg", Number(event.target.value))} /></div><div><label className={label}>Length (cm)</label><input type="number" min="0.01" step="0.01" className={field} value={form.lengthCm ?? ""} onChange={(event) => set("lengthCm", event.target.value ? Number(event.target.value) : null)} /></div><div><label className={label}>Width (cm)</label><input type="number" min="0.01" step="0.01" className={field} value={form.widthCm ?? ""} onChange={(event) => set("widthCm", event.target.value ? Number(event.target.value) : null)} /></div><div><label className={label}>Height (cm)</label><input type="number" min="0.01" step="0.01" className={field} value={form.heightCm ?? ""} onChange={(event) => set("heightCm", event.target.value ? Number(event.target.value) : null)} /></div></div>
    <div className="grid gap-3 md:grid-cols-3"><div><label className={label}>Shipping service *</label><select className={field} value={form.serviceType} onChange={(event) => set("serviceType", event.target.value)}><option>Standard</option><option>Next-Day</option><option>Same-Day</option></select></div><div><label className={label}>Payment status *</label><select className={field} value={form.paymentStatus} onChange={(event) => { const paid = event.target.value === "paid"; set("paymentStatus", paid ? "paid" : "pending"); if (!paid) set("paymentMethod", "unpaid"); else if (form.paymentMethod === "unpaid") set("paymentMethod", "cash"); }}><option value="paid">Paid at branch</option><option value="pending">Payment pending</option></select></div><div><label className={label}>Payment method</label><select className={field} disabled={form.paymentStatus !== "paid"} value={form.paymentMethod} onChange={(event) => set("paymentMethod", event.target.value as FormState["paymentMethod"])}><option value="cash">Cash</option><option value="gcash">GCash</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="unpaid">Unpaid</option></select></div></div>
    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={form.specialHandling} onChange={(event) => set("specialHandling", event.target.checked)} /> Special handling required</label>
    {quote && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs dark:border-emerald-900 dark:bg-emerald-950/30"><p className="font-bold text-emerald-800 dark:text-emerald-200">Shipping fee preview</p><div className="mt-2 grid grid-cols-2 gap-2 text-emerald-900 dark:text-emerald-100 sm:grid-cols-4"><span>Actual: {quote.actual_weight_kg} kg</span><span>Volumetric: {quote.volumetric_weight_kg} kg</span><span>Chargeable: {quote.chargeable_weight_kg} kg</span><span className="font-black">Total: ₱{Number(quote.total_shipping_fee ?? 0).toFixed(2)}</span></div></div>}
    {error && <p className="rounded-lg bg-rose-50 p-3 text-[11px] text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}{success && <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 p-3 text-[11px] text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> {success}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void preview()} disabled={busy || !canContinue} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold disabled:opacity-50 dark:border-slate-600">{busy && !quote && <Loader2 className="h-4 w-4 animate-spin" />} Calculate shipping fee</button><button type="submit" disabled={busy || !canContinue || !quote} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-pink-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-pink-600/20 disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Confirm walk-in transaction</button></div>
  </form>{receipt && <div className="hidden min-h-screen bg-white p-8 text-black print:block"><div className="mx-auto max-w-md space-y-5"><div className="text-center"><h1 className="text-2xl font-black">Airship Express</h1><p className="text-sm">Walk-in Parcel Receipt</p></div><div className="border-y border-dashed border-black py-4 text-sm"><p><strong>Receipt:</strong> {receipt.result.receipt_reference ?? "PAYMENT PENDING"}</p><p><strong>Transaction:</strong> {receipt.result.transaction_reference}</p><p><strong>Tracking:</strong> {receipt.result.tracking_number ?? receipt.result.reference}</p><p><strong>Branch:</strong> {receipt.branchName}</p></div><div className="space-y-1 text-sm"><p><strong>Sender / seller:</strong> {receipt.shipperName}</p><p><strong>Recipient:</strong> {receipt.consignee}</p><p><strong>Parcel count:</strong> 1</p><p><strong>Payment method:</strong> {receipt.paymentMethod}</p></div><div className="flex items-center justify-between border-t border-black pt-4 text-lg font-black"><span>Total</span><span>PHP {Number(receipt.result.total_shipping_fee ?? 0).toFixed(2)}</span></div><p className="text-center text-xs">Please keep this receipt for tracking.</p></div></div>}</>;
}
