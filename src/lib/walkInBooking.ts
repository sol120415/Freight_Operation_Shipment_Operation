import type { WalkInStatus, RoutingDepartment } from "@/types";

export type ScanMethod = "camera" | "physical" | "manual";
export type PaymentMethod = "cash" | "gcash" | "card" | "bank_transfer" | "unpaid";
export type PaymentStatus = "pending" | "paid";

export interface ScanPayload {
  trackingReference?: string;
  shipperName?: string;
  originAddress?: string;
  consignee?: string;
  recipientPhone?: string;
  destination?: string;
  addressLine1?: string;
  addressLine2?: string;
  barangay?: string;
  cityMunicipality?: string;
  cityIdentifier?: string;
  provinceOrRegion?: string;
  regionIdentifier?: string;
  postalCode?: string;
  description?: string;
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  serviceType?: string;
}

export interface ShippingQuote {
  rate_rule_id?: string;
  rule_code?: string;
  currency?: string;
  actual_weight_kg?: number;
  volumetric_weight_kg?: number;
  chargeable_weight_kg?: number;
  volume_cbm?: number;
  base_shipping_fee?: number;
  additional_weight_fee?: number;
  surcharge_amount?: number;
  special_handling_fee?: number;
  total_shipping_fee?: number;
  calculation_version?: string;
}

export interface WalkInBookingResult {
  transaction_id: string;
  transaction_reference: string;
  shipment_id: string;
  reference: string;
  tracking_number: string | null;
  workflow_state: WalkInStatus;
  processing_department: RoutingDepartment;
  routing_reason?: string | null;
  receipt_reference?: string | null;
  dispatch_target?: "FLEET" | "EXTERNAL_SUBSYSTEM" | null;
  total_shipping_fee: number;
  quote?: ShippingQuote;
  evidence_stored?: boolean;
  evidence_error?: string | null;
}

export function parseScanValue(value: string): ScanPayload & { rawValue: string } {
  const rawValue = value.trim();
  if (!rawValue) return { rawValue };
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const object = parsed as Record<string, unknown>;
      return {
        rawValue,
        trackingReference: text(object.trackingReference ?? object.tracking_number ?? object.tracking ?? object.reference),
        shipperName: text(object.shipperName ?? object.shipper_name ?? object.senderName ?? object.sender),
        originAddress: text(object.originAddress ?? object.origin_address ?? object.origin),
        consignee: text(object.consignee ?? object.recipientName ?? object.recipient),
        recipientPhone: text(object.recipientPhone ?? object.phone),
        destination: text(object.destination),
        addressLine1: text(object.addressLine1 ?? object.address_line_1 ?? object.address),
        addressLine2: text(object.addressLine2 ?? object.address_line_2),
        barangay: text(object.barangay),
        cityMunicipality: text(object.cityMunicipality ?? object.city),
        cityIdentifier: text(object.cityIdentifier ?? object.city_identifier),
        provinceOrRegion: text(object.provinceOrRegion ?? object.province),
        regionIdentifier: text(object.regionIdentifier ?? object.region_identifier),
        postalCode: text(object.postalCode ?? object.postal_code),
        description: text(object.description),
        weightKg: numberValue(object.weightKg ?? object.weight_kg),
        lengthCm: numberValue(object.lengthCm ?? object.length_cm),
        widthCm: numberValue(object.widthCm ?? object.width_cm),
        heightCm: numberValue(object.heightCm ?? object.height_cm),
        serviceType: text(object.serviceType ?? object.service_type),
      };
    }
  } catch {
    // Most physical scanners provide a plain tracking reference.
  }
  return { rawValue, trackingReference: rawValue };
}

export function normalizeScanReference(value: string): string {
  return value.trim().toLowerCase();
}

export function isDuplicateScan(lastReference: string | null, nextReference: string): boolean {
  return Boolean(lastReference && normalizeScanReference(lastReference) === normalizeScanReference(nextReference));
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberValue(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}
