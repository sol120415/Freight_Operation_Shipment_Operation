import { describe, expect, it } from "vitest";
import {
  routeStructuredDestination,
  validateStructuredDestination,
  type CoverageRule,
  type DestinationReference,
} from "@/lib/destinationRouting";

const references: DestinationReference[] = [
  {
    identifier: "MANILA_CITY",
    cityMunicipality: "City of Manila",
    regionIdentifier: "NCR",
    isAuthoritative: true,
    isActive: true,
  },
  {
    identifier: "QUEZON_CITY",
    cityMunicipality: "Quezon City",
    regionIdentifier: "NCR",
    isAuthoritative: true,
    isActive: true,
  },
  {
    identifier: "CALOOCAN_CITY",
    cityMunicipality: "Caloocan",
    regionIdentifier: "NCR",
    isAuthoritative: true,
    isActive: true,
  },
  {
    identifier: "MAKATI_CITY",
    cityMunicipality: "Makati",
    regionIdentifier: "NCR",
    isAuthoritative: true,
    isActive: true,
  },
  {
    identifier: "PASIG_CITY",
    cityMunicipality: "Pasig",
    regionIdentifier: "NCR",
    isAuthoritative: true,
    isActive: true,
  },
  {
    identifier: "CEBU_CITY",
    cityMunicipality: "Cebu City",
    regionIdentifier: "VII",
    isAuthoritative: true,
    isActive: true,
  },
];

const rules: CoverageRule[] = [
  {
    ruleCode: "CITY_MANILA_INTERNAL",
    ruleName: "City of Manila internal Fleet Operations coverage",
    cityIdentifier: "MANILA_CITY",
    regionIdentifier: "NCR",
    assignedDepartment: "Fleet Operations",
    active: true,
    priority: 10,
  },
];

function route(cityIdentifier: string, cityMunicipality: string, regionIdentifier = "NCR") {
  return routeStructuredDestination(
    {
      addressLine1: "10 Example Street",
      cityIdentifier,
      cityMunicipality,
      regionIdentifier,
      provinceOrRegion: "National Capital Region",
      countryCode: "PH",
    },
    references,
    rules,
  );
}

describe("Phase 1A destination validation and routing", () => {
  it("routes the verified City of Manila to Fleet Operations", () => {
    expect(route("MANILA_CITY", "City of Manila")).toMatchObject({
      department: "Fleet Operations",
      outcome: "assigned",
      reasonCode: "CITY_OF_MANILA_COVERED",
    });
  });

  it.each([
    ["Quezon City", "QUEZON_CITY", "NCR"],
    ["Caloocan", "CALOOCAN_CITY", "NCR"],
    ["Makati", "MAKATI_CITY", "NCR"],
    ["Pasig", "PASIG_CITY", "NCR"],
    ["Cebu City", "CEBU_CITY", "VII"],
  ])("routes %s to Customer Service", (city, identifier, regionIdentifier) => {
    expect(route(identifier, city, regionIdentifier)).toMatchObject({
      department: "Customer Service",
      outcome: "assigned",
      reasonCode: "OUTSIDE_CONFIGURED_COVERAGE",
    });
  });

  it("does not use a street containing Manila as coverage evidence", () => {
    expect(
      route("MAKATI_CITY", "Makati"),
    ).toMatchObject({ department: "Customer Service" });
  });

  it("sends a missing city to manual review", () => {
    const destination = {
      addressLine1: "Unknown address",
      regionIdentifier: "NCR",
      countryCode: "PH",
    };
    expect(validateStructuredDestination(destination, references)).toMatchObject({
      status: "manual_review",
      reasonCode: "DESTINATION_INCOMPLETE",
    });
    expect(routeStructuredDestination(destination, references, rules)).toMatchObject({
      department: "Manual Destination Review",
      outcome: "manual_review",
    });
  });

  it("sends a missing address line to manual review", () => {
    const destination = {
      cityIdentifier: "MANILA_CITY",
      cityMunicipality: "City of Manila",
      regionIdentifier: "NCR",
      countryCode: "PH",
    };
    expect(routeStructuredDestination(destination, references, rules)).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "DESTINATION_INCOMPLETE",
    });
  });

  it("sends a whitespace-only address line to manual review", () => {
    expect(routeStructuredDestination(
      { addressLine1: "   ", regionIdentifier: "NCR", countryCode: "PH" },
      references,
      rules,
    )).toMatchObject({ department: "Manual Destination Review" });
  });

  it("sends a conflicting city identifier to manual review", () => {
    const destination = {
      addressLine1: "10 Example Street",
      cityIdentifier: "MAKATI_CITY",
      cityMunicipality: "City of Manila",
      regionIdentifier: "NCR",
      countryCode: "PH",
    };
    expect(validateStructuredDestination(destination, references).status).toBe("ambiguous");
    expect(routeStructuredDestination(destination, references, rules).department).toBe(
      "Manual Destination Review",
    );
  });

  it("sends a non-Philippine destination to manual review", () => {
    expect(routeStructuredDestination(
      {
        addressLine1: "10 Manila Road",
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
        countryCode: "US",
      },
      references,
      rules,
    )).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "DESTINATION_COUNTRY_UNSUPPORTED",
    });
  });

  it("sends a postal-code conflict to manual review", () => {
    const postalReferences = references.map((reference) =>
      reference.identifier === "MANILA_CITY"
        ? { ...reference, postalCodes: ["1000"] }
        : reference,
    );
    expect(routeStructuredDestination(
      {
        addressLine1: "10 Example Street",
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
        postalCode: "9999",
        countryCode: "PH",
      },
      postalReferences,
      rules,
    )).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "DESTINATION_POSTAL_CODE_CONFLICT",
    });
  });

  it("sends an inactive reference to manual review", () => {
    const inactiveReferences = references.map((reference) =>
      reference.identifier === "MANILA_CITY"
        ? { ...reference, isActive: false }
        : reference,
    );
    expect(routeStructuredDestination(
      {
        addressLine1: "10 Example Street",
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
        countryCode: "PH",
      },
      inactiveReferences,
      rules,
    )).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "DESTINATION_REFERENCE_UNAVAILABLE",
    });
  });

  it("sends a destination with an inactive coverage rule to Customer Service", () => {
    expect(routeStructuredDestination(
      {
        addressLine1: "10 Example Street",
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
        countryCode: "PH",
      },
      references,
      rules.map((rule) => ({ ...rule, active: false })),
    )).toMatchObject({
      department: "Customer Service",
      reasonCode: "OUTSIDE_CONFIGURED_COVERAGE",
    });
  });

  it("sends equal-priority duplicate rules to manual review", () => {
    expect(routeStructuredDestination(
      {
        addressLine1: "10 Example Street",
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
        countryCode: "PH",
      },
      references,
      [
        ...rules,
        { ...rules[0], ruleCode: "CITY_MANILA_DUPLICATE" },
      ],
    )).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "AMBIGUOUS_COVERAGE_RULE",
    });
  });

  it("does not trust a client-supplied department", () => {
    const manipulated = {
      addressLine1: "10 Example Street",
      cityIdentifier: "MAKATI_CITY",
      cityMunicipality: "Makati",
      regionIdentifier: "NCR",
      countryCode: "PH",
      department: "Fleet Operations",
    } as unknown as Parameters<typeof routeStructuredDestination>[0];
    expect(routeStructuredDestination(manipulated, references, rules).department).toBe(
      "Customer Service",
    );
  });

  it("does not claim authority when the reference dataset is unavailable", () => {
    const unverified = references.map((reference) => ({
      ...reference,
      isAuthoritative: false,
    }));
    const validation = validateStructuredDestination(
      {
        cityIdentifier: "MANILA_CITY",
        cityMunicipality: "City of Manila",
        regionIdentifier: "NCR",
      },
      unverified,
    );
    expect(routeStructuredDestination({
      addressLine1: "10 Example Street",
      cityIdentifier: "MANILA_CITY",
      cityMunicipality: "City of Manila",
      regionIdentifier: "NCR",
      countryCode: "PH",
    }, unverified, rules)).toMatchObject({
      department: "Manual Destination Review",
      reasonCode: "DESTINATION_REFERENCE_UNAVAILABLE",
    });
  });
});
