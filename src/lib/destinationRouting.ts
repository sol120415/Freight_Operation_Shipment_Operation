export type DestinationValidationStatus =
  | "pending"
  | "validated"
  | "invalid"
  | "ambiguous"
  | "manual_review";

export type RoutingDepartment =
  | "Fleet Operations"
  | "Customer Service"
  | "Manual Destination Review";

export type RoutingOutcome = "assigned" | "manual_review";

export interface StructuredDestination {
  addressLine1?: string | null;
  addressLine2?: string | null;
  barangay?: string | null;
  cityMunicipality?: string | null;
  cityIdentifier?: string | null;
  provinceOrRegion?: string | null;
  regionIdentifier?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
}
export interface DestinationReference {
  identifier: string;
  cityMunicipality: string;
  regionIdentifier: string;
  isAuthoritative: boolean;
  isActive: boolean;
  postalCodes?: readonly string[];
}
export interface CoverageRule {
  ruleCode: string;
  ruleName: string;
  cityIdentifier: string;
  regionIdentifier: string;
  assignedDepartment: RoutingDepartment;
  active: boolean;
  priority: number;
}

export interface DestinationValidationResult {
  status: DestinationValidationStatus;
  reasonCode: string;
  reason: string;
  normalized: StructuredDestination;
}

export interface RoutingDecision {
  department: RoutingDepartment;
  outcome: RoutingOutcome;
  reasonCode: string;
  reason: string;
  validationStatus: DestinationValidationStatus;
  coverageRuleCode: string | null;
}

const text = (value: string | null | undefined) => value?.trim() ?? "";

function normalize(value: string | null | undefined): string | null {
  const normalized = text(value).replace(/\s+/g, " ");
  return normalized || null;
}

function normalizeCountry(value: string | null | undefined): string | null {
  return normalize(value)?.toUpperCase() ?? null;
}

export function validateStructuredDestination(
  destination: StructuredDestination,
  references: readonly DestinationReference[],
): DestinationValidationResult {
  const normalized: StructuredDestination = {
    addressLine1: normalize(destination.addressLine1),
    addressLine2: normalize(destination.addressLine2),
    barangay: normalize(destination.barangay),
    cityMunicipality: normalize(destination.cityMunicipality),
    cityIdentifier: normalize(destination.cityIdentifier),
    provinceOrRegion: normalize(destination.provinceOrRegion),
    regionIdentifier: normalize(destination.regionIdentifier),
    postalCode: normalize(destination.postalCode),
    countryCode: normalizeCountry(destination.countryCode),
  };

  if (
    !normalized.addressLine1 ||
    !normalized.cityIdentifier ||
    !normalized.regionIdentifier ||
    !normalized.countryCode
  ) {
    return {
      status: "manual_review",
      reasonCode: "DESTINATION_INCOMPLETE",
      reason: "Address line 1, country, city, and region are required before routing.",
      normalized,
    };
  }

  if (normalized.countryCode !== "PH") {
    return {
      status: "manual_review",
      reasonCode: "DESTINATION_COUNTRY_UNSUPPORTED",
      reason: "Only Philippine destinations are supported by the current coverage rules.",
      normalized,
    };
  }

  const reference = references.find(
    (item) =>
      item.identifier === normalized.cityIdentifier &&
      item.regionIdentifier === normalized.regionIdentifier,
  );

  if (!reference || !reference.isActive || !reference.isAuthoritative) {
    return {
      status: "manual_review",
      reasonCode: "DESTINATION_REFERENCE_UNAVAILABLE",
      reason: "The city and region could not be verified against an authoritative reference.",
      normalized,
    };
  }

  if (
    normalized.cityMunicipality &&
    normalized.cityMunicipality.toLocaleLowerCase() !==
      reference.cityMunicipality.toLocaleLowerCase()
  ) {
    return {
      status: "ambiguous",
      reasonCode: "DESTINATION_CITY_CONFLICT",
      reason: "The city name conflicts with the selected city identifier.",
      normalized,
    };
  }

  if (
    reference.postalCodes?.length &&
    !normalized.postalCode
  ) {
    return {
      status: "manual_review",
      reasonCode: "DESTINATION_POSTAL_CODE_REQUIRED",
      reason: "A postal code is required for this reference area.",
      normalized,
    };
  }

  if (
    reference.postalCodes?.length &&
    normalized.postalCode &&
    !reference.postalCodes.includes(normalized.postalCode)
  ) {
    return {
      status: "ambiguous",
      reasonCode: "DESTINATION_POSTAL_CODE_CONFLICT",
      reason: "The postal code does not match the selected city reference.",
      normalized,
    };
  }

  return {
    status: "validated",
    reasonCode: "DESTINATION_VALIDATED",
    reason: "The structured destination matches an authoritative reference.",
    normalized,
  };
}

export function routeStructuredDestination(
  destination: StructuredDestination,
  references: readonly DestinationReference[],
  rules: readonly CoverageRule[],
): RoutingDecision {
  const validation = validateStructuredDestination(destination, references);

  if (validation.status !== "validated") {
    return {
      department: "Manual Destination Review",
      outcome: "manual_review",
      reasonCode: validation.reasonCode,
      reason: validation.reason,
      validationStatus: validation.status,
      coverageRuleCode: null,
    };
  }

  const cityIdentifier = validation.normalized.cityIdentifier;
  const regionIdentifier = validation.normalized.regionIdentifier;
  const reference = references.find(
    (item) =>
      item.identifier === cityIdentifier &&
      item.regionIdentifier === regionIdentifier &&
      item.isActive &&
      item.isAuthoritative,
  );

  if (!reference) {
    return {
      department: "Manual Destination Review",
      outcome: "manual_review",
      reasonCode: "DESTINATION_REFERENCE_UNAVAILABLE",
      reason: "The destination reference is not authoritative or is inactive.",
      validationStatus: "manual_review",
      coverageRuleCode: null,
    };
  }

  const matchingRules = rules
    .filter(
      (item) =>
        item.active &&
        item.cityIdentifier === cityIdentifier &&
        item.regionIdentifier === regionIdentifier,
    )
    .sort((a, b) => a.priority - b.priority);

  const rule = matchingRules[0];

  if (
    rule &&
    matchingRules.filter((item) => item.priority === rule.priority).length > 1
  ) {
    return {
      department: "Manual Destination Review",
      outcome: "manual_review",
      reasonCode: "AMBIGUOUS_COVERAGE_RULE",
      reason: "More than one active coverage rule has the same priority.",
      validationStatus: "manual_review",
      coverageRuleCode: null,
    };
  }

  if (rule) {
    const manual = rule.assignedDepartment === "Manual Destination Review";
    return {
      department: rule.assignedDepartment,
      outcome: manual ? "manual_review" : "assigned",
      reasonCode:
        rule.assignedDepartment === "Fleet Operations"
          ? "CITY_OF_MANILA_COVERED"
          : "COVERAGE_RULE_MATCHED",
      reason: rule.ruleName,
      validationStatus: "validated",
      coverageRuleCode: rule.ruleCode,
    };
  }

  return {
    department: "Customer Service",
    outcome: "assigned",
    reasonCode: "OUTSIDE_CONFIGURED_COVERAGE",
    reason: "The verified destination is outside the active internal coverage rules.",
    validationStatus: "validated",
    coverageRuleCode: null,
  };
}

