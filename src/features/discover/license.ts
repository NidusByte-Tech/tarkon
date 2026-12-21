// Pure Discover helper: maps a Hub license identifier to usage-compliance hints.

export interface LicenseCompliance {
  isUnspecified: boolean;
  displayLabel: string;
  commercial: "permitted" | "restricted" | "check";
  personal: "permitted" | "check";
  warningKey:
    | "unspecified"
    | "nonCommercial"
    | "attribution"
    | "researchOnly"
    | "community"
    | "custom"
    | null;
}

export function classifyLicenseCompliance(
  license: string | null | undefined,
): LicenseCompliance {
  const raw = license?.trim() ?? "";
  const lower = raw.toLowerCase();
  if (!raw || lower === "unknown" || lower === "none") {
    return {
      isUnspecified: true,
      displayLabel: "",
      commercial: "restricted",
      personal: "check",
      warningKey: "unspecified",
    };
  }
  if (
    lower.includes("apache") ||
    lower === "mit" ||
    lower.startsWith("mit-") ||
    lower.includes("bsd") ||
    lower === "isc" ||
    lower === "unlicense"
  ) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "permitted",
      personal: "permitted",
      warningKey: null,
    };
  }
  if (lower.includes("by-nc") || lower.includes("non-commercial") || lower.includes("noncommercial")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "restricted",
      personal: "permitted",
      warningKey: "nonCommercial",
    };
  }
  if (lower.includes("research")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "restricted",
      personal: "permitted",
      warningKey: "researchOnly",
    };
  }
  if (lower.startsWith("cc-by")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "permitted",
      personal: "permitted",
      warningKey: "attribution",
    };
  }
  if (lower.includes("llama") || lower.includes("gemma") || lower.includes("qwen")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "check",
      personal: "permitted",
      warningKey: "community",
    };
  }
  return {
    isUnspecified: false,
    displayLabel: raw,
    commercial: "check",
    personal: "permitted",
    warningKey: "custom",
  };
}
