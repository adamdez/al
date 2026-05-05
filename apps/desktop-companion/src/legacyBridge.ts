import { type DesktopCompanionConfig } from "./config.js";

export interface LegacyBridgeStack {
  live: boolean;
  missingAccess: string[];
  details: Record<string, unknown>;
}

export interface LegacyBridgeHealth {
  ok?: boolean;
  capabilities?: Record<string, boolean>;
  brandMediaProduction?: LegacyBridgeStack;
  browserVendorCartReview?: LegacyBridgeStack;
}

async function fetchLegacyJson(
  config: DesktopCompanionConfig,
  path: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${config.legacyBridgeUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : `Legacy bridge ${path} failed with HTTP ${response.status}.`,
    );
  }
  return payload || {};
}

export async function inspectLegacyBridgeHealth(
  config: DesktopCompanionConfig,
): Promise<LegacyBridgeHealth | null> {
  try {
    return (await fetchLegacyJson(config, "/health", { method: "GET" })) as LegacyBridgeHealth;
  } catch {
    return null;
  }
}

export async function runLegacyMediaProduction(
  config: DesktopCompanionConfig,
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return fetchLegacyJson(config, "/media/brand-assets", {
    method: "POST",
    body: JSON.stringify(input || {}),
  });
}

export async function runLegacyStaticBrandSwap(
  config: DesktopCompanionConfig,
  input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return fetchLegacyJson(config, "/image/static-brand-swap", {
    method: "POST",
    body: JSON.stringify(input || {}),
  });
}
