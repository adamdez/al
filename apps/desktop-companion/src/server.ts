import http from "node:http";
import {
  type DesktopCompanionConfig,
} from "./config.js";
import { probeCodexCli, readLatestCodexLedger } from "./codexRunner.js";
import { type DesktopPathRegistry } from "./pathRegistry.js";
import { buildDesktopCapabilities, pollRelayOnce } from "./relay.js";
import { runDesktopSelfTest } from "./selfTest.js";
import { runVendorCartReview } from "./vendorCart.js";
import {
  inspectLegacyBridgeHealth,
  runLegacyMediaProduction,
  runLegacyStaticBrandSwap,
} from "./legacyBridge.js";

function json(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(`${JSON.stringify(payload, null, 2)}\n`);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  const parsed = JSON.parse(raw) as unknown;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function createDesktopCompanionServer(
  config: DesktopCompanionConfig,
  registry: DesktopPathRegistry,
): http.Server {
  return http.createServer(async (req, res) => {
    try {
      if (!req.url) {
        json(res, 400, { ok: false, error: "Missing request URL." });
        return;
      }

      const url = new URL(req.url, `http://127.0.0.1:${config.port}`);

      if (req.method === "GET" && url.pathname === "/health") {
        const codexProbe = probeCodexCli(config);
        const codexLedger = await readLatestCodexLedger(config);
        const legacyHealth = await inspectLegacyBridgeHealth(config);
        json(res, 200, {
          ok: true,
          companionId: config.companionId,
          observedAt: new Date().toISOString(),
          relayApiBase: config.relayApiBase,
          relayConfigured: Boolean(config.remoteBridgeSecret),
          capabilities: buildDesktopCapabilities(codexProbe.ok, legacyHealth?.capabilities || {}),
          legacyBridge: {
            url: config.legacyBridgeUrl,
            ok: legacyHealth?.ok === true,
            brandMediaProduction: legacyHealth?.brandMediaProduction || null,
            browserVendorCartReview: legacyHealth?.browserVendorCartReview || null,
          },
          codexProbe: {
            ...codexProbe,
            model: config.codexModel,
            lastSuccessAt: codexLedger.lastSuccessAt,
            lastFailureAt: codexLedger.lastFailureAt,
          },
          pathRegistryFile: config.pathRegistryFile,
          outputRoot: config.outputRoot,
          codexOutputRoot: config.codexOutputRoot,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/capabilities") {
        const codexProbe = probeCodexCli(config);
        const legacyHealth = await inspectLegacyBridgeHealth(config);
        json(res, 200, {
          ok: true,
          capabilities: buildDesktopCapabilities(codexProbe.ok, legacyHealth?.capabilities || {}),
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/self-test") {
        const result = await runDesktopSelfTest(config, registry);
        json(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/relay/poll-once") {
        const result = await pollRelayOnce(config, registry);
        json(res, 200, { ok: true, ...result });
        return;
      }

      if (req.method === "POST" && url.pathname === "/browser/vendor-cart-review") {
        const body = await readJsonBody(req);
        const result = await runVendorCartReview(config, body);
        json(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/media/brand-assets") {
        const body = await readJsonBody(req);
        const result = await runLegacyMediaProduction(config, body);
        json(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/image/static-brand-swap") {
        const body = await readJsonBody(req);
        const result = await runLegacyStaticBrandSwap(config, body);
        json(res, 200, result);
        return;
      }

      json(res, 404, { ok: false, error: `Unknown path: ${url.pathname}` });
    } catch (error) {
      json(res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown desktop companion error.",
      });
    }
  });
}
