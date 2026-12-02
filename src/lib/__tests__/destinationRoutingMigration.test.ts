import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261110090000_destination_routing_foundation.sql",
  ),
  "utf8",
);

describe("Phase 1A migration security contract", () => {
  it("does not accept a caller-controlled actor or department", () => {
    expect(migration).not.toMatch(/p_actor\s+uuid/i);
    expect(migration).not.toMatch(/p_department/i);
    expect(migration).toMatch(/decided_by\s*\)\s*values[\s\S]*auth\.uid\(\)/i);
  });

  it("revalidates required destination fields in SQL", () => {
    expect(migration).toMatch(/address_line_1/i);
    expect(migration).toMatch(/DESTINATION_INCOMPLETE/i);
    expect(migration).toMatch(/DESTINATION_COUNTRY_UNSUPPORTED/i);
    expect(migration).toMatch(/upper\(trim\(v_dest\.country_code\)\)\s*<>\s*'PH'/i);
    expect(migration).toMatch(/DESTINATION_CITY_CONFLICT/i);
    expect(migration).toMatch(/DESTINATION_POSTAL_CODE_CONFLICT/i);
    expect(migration).toMatch(/AMBIGUOUS_COVERAGE_RULE/i);
  });

  it("constrains and protects routing history", () => {
    expect(migration).toMatch(/destination_validation_status\s+in\s*\('pending',\s*'validated',\s*'invalid',\s*'ambiguous',\s*'manual_review'\)/i);
    expect(migration).toMatch(/create policy[\s\S]*routing history: ops read/i);
    expect(migration).not.toMatch(/on public\.shipment_routing_decisions for (insert|update|delete)/i);
    expect(migration).toMatch(/trg_audit_shipment_routing_decisions/i);
  });

  it("restricts routing execution and public function access", () => {
    expect(migration).toMatch(/create or replace function public\.can_resolve_destination_routing/i);
    expect(migration).toMatch(/if not public\.can_resolve_destination_routing\(\)/i);
    expect(migration).toMatch(/revoke all on function public\.resolve_shipment_routing\(uuid, uuid\) from public, anon/i);
    expect(migration).toMatch(/revoke all on function public\.can_manage_destination_coverage\(\) from public, anon/i);
    expect(migration).toMatch(/revoke all on function public\.can_resolve_destination_routing\(\) from public, anon/i);
  });

  it("audits coverage and destination configuration changes", () => {
    expect(migration).toMatch(/trg_audit_destination_reference_areas/i);
    expect(migration).toMatch(/trg_audit_service_coverage_rules/i);
    expect(migration).toMatch(/trg_audit_shipment_destinations/i);
  });
});
