import { describe, expect, it } from "vitest";
import { isDuplicateScan, normalizeScanReference, parseScanValue } from "@/lib/walkInBooking";

describe("walk-in scanner helpers", () => {
  it("parses a plain barcode as a tracking reference", () => {
    expect(parseScanValue("  AX-123  ")).toMatchObject({ rawValue: "AX-123", trackingReference: "AX-123" });
  });

  it("parses structured QR shipment data without inventing missing values", () => {
    const parsed = parseScanValue(JSON.stringify({ tracking_number: "AX-123", sender: "Mia's Store", origin_address: "Quezon City", recipient: "Mia Santos", weight_kg: 2.5 }));
    expect(parsed).toMatchObject({ trackingReference: "AX-123", shipperName: "Mia's Store", originAddress: "Quezon City", consignee: "Mia Santos", weightKg: 2.5 });
    expect(parsed.destination).toBeUndefined();
  });

  it("normalizes repeated scans and blocks a duplicate", () => {
    expect(normalizeScanReference(" AX-123 ")).toBe("ax-123");
    expect(isDuplicateScan("AX-123", " ax-123 ")).toBe(true);
    expect(isDuplicateScan("AX-123", "AX-124")).toBe(false);
  });
});
