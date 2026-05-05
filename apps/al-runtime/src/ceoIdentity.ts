const CEO_OWNER_BY_BUSINESS = {
  dominion: "Jerry",
  wrenchready: "Tom",
} as const;

const LEGACY_OWNER_ALIASES: Record<string, string> = {
  "dominion ceo": CEO_OWNER_BY_BUSINESS.dominion,
  "wrenchready ceo": CEO_OWNER_BY_BUSINESS.wrenchready,
};

function normalizedOwnerKey(value: string): string {
  return value.trim().toLowerCase();
}

export function defaultOwnerForBusiness(
  businessId: string | null | undefined,
): string {
  if (businessId === "dominion") {
    return CEO_OWNER_BY_BUSINESS.dominion;
  }

  if (businessId === "wrenchready") {
    return CEO_OWNER_BY_BUSINESS.wrenchready;
  }

  return "AL";
}

export function normalizeOwnerLabel(
  owner: string | null | undefined,
  businessId?: string | null,
): string {
  const fallback = defaultOwnerForBusiness(businessId ?? null);
  if (typeof owner !== "string" || owner.trim().length === 0) {
    return fallback;
  }

  const normalized = owner.trim();
  const alias = LEGACY_OWNER_ALIASES[normalizedOwnerKey(normalized)];
  return alias || normalized;
}

