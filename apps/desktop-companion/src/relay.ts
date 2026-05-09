import {
  type DesktopCompanionConfig,
} from "./config.js";
import fs from "node:fs/promises";
import {
  type DesktopPathRegistry,
} from "./pathRegistry.js";
import {
  probeCodexCli,
  readLatestCodexLedger,
  runCodexLocalTask,
} from "./codexRunner.js";
import { runDesktopSelfTest } from "./selfTest.js";
import { inspectVendorCartStack, runVendorCartReview } from "./vendorCart.js";
import {
  inspectLegacyBridgeHealth,
  runLegacyMediaProduction,
  runLegacyStaticBrandSwap,
} from "./legacyBridge.js";

interface RemoteBridgeRequest {
  id: string;
  name: string;
  input: Record<string, unknown>;
  accountabilityJobId?: number;
}

interface RemoteBridgeBundle {
  jobId: number;
  status: string;
  task: string;
  requests: RemoteBridgeRequest[];
}

interface RemoteBridgeClaimResponse {
  ok: boolean;
  bundle: RemoteBridgeBundle | null;
  error?: string;
}

export function buildDesktopCapabilities(
  codexAvailable = true,
  legacyCapabilities: Record<string, boolean> = {},
): Record<string, boolean> {
  const vendorCartLive = true;
  const mediaLive = legacyCapabilities.media_generation === true;
  const staticImageEditLive = legacyCapabilities.static_image_edit === true;
  return {
    desktop_companion: true,
    file_read: true,
    file_write: true,
    codex_execution: codexAvailable,
    pdf_merge: false,
    desktop_self_test: true,
    codex_local_task: codexAvailable,
    browser_automation: vendorCartLive,
    vendor_site_access: vendorCartLive,
    design_mockup: false,
    screenshot_capture: vendorCartLive,
    cart_preparation: false,
    review_checkpoint: true,
    "vendor_shopping.dynamic": vendorCartLive,
    "vendor_cart.business_cards": vendorCartLive,
    "vendor_cart.vehicle_magnets": vendorCartLive,
    "purchase.requires_approval": true,
    media_generation: mediaLive,
    media_runway: legacyCapabilities.media_runway === true,
    media_gif_export: legacyCapabilities.media_gif_export === true,
    static_image_edit: staticImageEditLive,
  };
}

function remoteBridgeHeaders(config: DesktopCompanionConfig): Record<string, string> {
  if (!config.remoteBridgeSecret) {
    throw new Error("AL_REMOTE_BRIDGE_SECRET is not configured for the desktop companion.");
  }
  return {
    "Content-Type": "application/json",
    "x-al-remote-bridge-secret": config.remoteBridgeSecret,
  };
}

export async function sendRelayHeartbeat(
  config: DesktopCompanionConfig,
): Promise<{ ok: boolean; observedAt: string | null }> {
  const codexProbe = probeCodexCli(config);
  const codexLedger = await readLatestCodexLedger(config);
  const legacyHealth = await inspectLegacyBridgeHealth(config);
  const response = await fetch(`${config.relayApiBase}/api/al/remote-bridge/heartbeat`, {
    method: "POST",
    headers: remoteBridgeHeaders(config),
    body: JSON.stringify({
      clientId: config.companionId,
      relayApiBase: config.relayApiBase,
      bridgeAuthRequired: false,
      capabilities: buildDesktopCapabilities(codexProbe.ok, legacyHealth?.capabilities || {}),
      codexProbe: {
        ...codexProbe,
        model: config.codexModel,
        lastSuccessAt: codexLedger.lastSuccessAt,
        lastFailureAt: codexLedger.lastFailureAt,
      },
      coworkProbe: {
        ok: false,
        status: "retired",
        detail: "Legacy cowork executor is not owned by the desktop companion.",
      },
      claudeAuth: {
        configured: false,
        status: "not_configured",
        detail: "Desktop companion owns local filesystem and Codex CLI execution.",
        oauthExpired: false,
        apiKeyPresent: false,
      },
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; observedAt?: string | null; error?: string }
    | null;

  if (!response.ok || payload?.ok !== true) {
    throw new Error(payload?.error || `Heartbeat failed with HTTP ${response.status}.`);
  }

  return {
    ok: true,
    observedAt: typeof payload.observedAt === "string" ? payload.observedAt : null,
  };
}

export async function claimNextRelayBundle(
  config: DesktopCompanionConfig,
): Promise<RemoteBridgeBundle | null> {
  const response = await fetch(`${config.relayApiBase}/api/al/remote-bridge/poll`, {
    method: "POST",
    headers: remoteBridgeHeaders(config),
    body: JSON.stringify({
      clientId: config.companionId,
    }),
  });

  const payload = (await response.json().catch(() => null)) as RemoteBridgeClaimResponse | null;
  if (!response.ok || payload?.ok !== true) {
    throw new Error(payload?.error || `Poll failed with HTTP ${response.status}.`);
  }

  return payload.bundle;
}

async function executeRelayRequest(
  request: RemoteBridgeRequest,
  config: DesktopCompanionConfig,
  registry: DesktopPathRegistry,
): Promise<string> {
  switch (request.name) {
    case "desktop_companion_self_test": {
      const result = await runDesktopSelfTest(config, registry);
      return JSON.stringify(result, null, 2);
    }
    case "desktop_companion_health": {
      const codexProbe = probeCodexCli(config);
      const codexLedger = await readLatestCodexLedger(config);
      const legacyHealth = await inspectLegacyBridgeHealth(config);
      return JSON.stringify(
        {
          ok: true,
          companionId: config.companionId,
          observedAt: new Date().toISOString(),
          relayConfigured: Boolean(config.remoteBridgeSecret),
          capabilities: buildDesktopCapabilities(codexProbe.ok, legacyHealth?.capabilities || {}),
          legacyBridge: {
            url: config.legacyBridgeUrl,
            ok: legacyHealth?.ok === true,
            brandMediaProduction: legacyHealth?.brandMediaProduction || null,
          },
          codexProbe: {
            ...codexProbe,
            model: config.codexModel,
            lastSuccessAt: codexLedger.lastSuccessAt,
            lastFailureAt: codexLedger.lastFailureAt,
          },
        },
        null,
        2,
      );
    }
    case "codex_local_task":
    case "codex_task": {
      const result = await runCodexLocalTask({
        requestId: request.id,
        requestName: request.name,
        requestInput: request.input,
        config,
        registry,
      });
      return JSON.stringify(result, null, 2);
    }
    case "vendor_cart.business_cards":
    case "browser_vendor_cart_review": {
      const result = await runVendorCartReview(config, request.input);
      return JSON.stringify(result, null, 2);
    }
    case "vendor_cart_stack": {
      return JSON.stringify(inspectVendorCartStack(config), null, 2);
    }
    case "media_production": {
      const result = await runLegacyMediaProduction(config, request.input);
      return JSON.stringify(result, null, 2);
    }
    case "static_brand_swap": {
      const result = await runLegacyStaticBrandSwap(config, request.input);
      return JSON.stringify(result, null, 2);
    }
    default:
      return JSON.stringify(
        {
          ok: false,
          error: `Unsupported desktop companion request: ${request.name}`,
        },
        null,
        2,
      );
  }
}

export async function completeRelayBundle(input: {
  config: DesktopCompanionConfig;
  jobId: number;
  results: Array<{ id: string; name: string; result: string }>;
  isError?: boolean;
  errorMessage?: string | null;
}): Promise<void> {
  const response = await fetch(`${input.config.relayApiBase}/api/al/remote-bridge/complete`, {
    method: "POST",
    headers: remoteBridgeHeaders(input.config),
    body: JSON.stringify({
      jobId: input.jobId,
      clientId: input.config.companionId,
      isError: input.isError === true,
      errorMessage: input.errorMessage || null,
      results: input.results,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; error?: string }
    | null;
  if (!response.ok || payload?.ok !== true) {
    throw new Error(payload?.error || `Complete failed with HTTP ${response.status}.`);
  }
}

export async function pollRelayOnce(
  config: DesktopCompanionConfig,
  registry: DesktopPathRegistry,
): Promise<{
  claimedJobId: number | null;
  processedRequests: number;
  completed: boolean;
}> {
  await sendRelayHeartbeat(config);
  const bundle = await claimNextRelayBundle(config);
  if (!bundle) {
    return {
      claimedJobId: null,
      processedRequests: 0,
      completed: false,
    };
  }

  const results = [];
  let isError = false;
  let errorMessage: string | null = null;
  for (const request of bundle.requests) {
    try {
      const result = await executeRelayRequest(request, config, registry);
      results.push({
        id: request.id,
        name: request.name,
        result,
      });
    } catch (error) {
      isError = true;
      errorMessage = error instanceof Error ? error.message : "Unknown desktop companion request error.";
      results.push({
        id: request.id,
        name: request.name,
        result: JSON.stringify(
          {
            ok: false,
            error: errorMessage,
          },
          null,
          2,
        ),
      });
    }
  }

  await completeRelayBundle({
    config,
    jobId: bundle.jobId,
    results,
    isError,
    errorMessage,
  });

  return {
    claimedJobId: bundle.jobId,
    processedRequests: results.length,
    completed: true,
  };
}

async function writeStatusFile(
  config: DesktopCompanionConfig,
  status: Record<string, unknown>,
): Promise<void> {
  await fs.mkdir(config.jobLedgerRoot, { recursive: true });
  await fs.mkdir(config.outputRoot, { recursive: true });
  await fs.writeFile(
    config.statusFile,
    JSON.stringify(
      {
        companionId: config.companionId,
        relayApiBase: config.relayApiBase,
        observedAt: new Date().toISOString(),
        ...status,
      },
      null,
      2,
    ),
    "utf8",
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function safeRelayHeartbeat(config: DesktopCompanionConfig): Promise<void> {
  try {
    await sendRelayHeartbeat(config);
  } catch (error) {
    console.error(
      `Relay heartbeat failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function runRelayLoop(
  config: DesktopCompanionConfig,
  registry: DesktopPathRegistry,
): Promise<void> {
  await writeStatusFile(config, {
    status: "starting",
    pollIntervalMs: config.pollIntervalMs,
  });

  const heartbeatInterval = Math.max(10000, Math.min(config.pollIntervalMs, 30000));
  const heartbeatTimer = setInterval(() => {
    void safeRelayHeartbeat(config);
  }, heartbeatInterval);

  try {
    while (true) {
      const startedAt = new Date().toISOString();
      try {
        const result = await pollRelayOnce(config, registry);
        await writeStatusFile(config, {
          status: "online",
          lastPollStartedAt: startedAt,
          lastPollCompletedAt: new Date().toISOString(),
          lastPollResult: result,
        });
      } catch (error) {
        await writeStatusFile(config, {
          status: "degraded",
          lastPollStartedAt: startedAt,
          lastPollFailedAt: new Date().toISOString(),
          error: error instanceof Error ? error.message : "Unknown relay loop error.",
        });
        console.error(error instanceof Error ? error.message : error);
      }

      await sleep(config.pollIntervalMs);
    }
  } finally {
    clearInterval(heartbeatTimer);
  }
}
