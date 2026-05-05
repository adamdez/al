import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import dotenv from "dotenv";

export interface DesktopCompanionConfig {
  alRoot: string;
  localEnvPath: string;
  relayApiBase: string;
  remoteBridgeSecret: string;
  companionId: string;
  port: number;
  pathRegistryFile: string;
  outputRoot: string;
  codexOutputRoot: string;
  jobLedgerRoot: string;
  statusFile: string;
  pollIntervalMs: number;
  codexCommand: string;
  codexModel: string;
  codexTimeoutMs: number;
  playwrightRoot: string;
  wrenchReadyLogoPath: string;
  legacyBridgeUrl: string;
}

function findAlRoot(startAt: string): string {
  let current = startAt;

  while (true) {
    const hasRootMarkers =
      existsSync(path.join(current, "CLAUDE.md")) &&
      existsSync(path.join(current, "apps", "al-runtime"));

    if (hasRootMarkers) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error("Could not find AL root for desktop companion.");
    }

    current = parent;
  }
}

function sanitizeCompanionId(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 120) || "desktop-companion";
}

export function loadDesktopCompanionConfig(): DesktopCompanionConfig {
  const alRoot = findAlRoot(process.cwd());
  dotenv.config({ path: path.join(alRoot, ".env") });

  const localEnvPath = path.resolve(
    alRoot,
    process.env.AL_LOCAL_ENV_PATH || "./.local-secrets/al-runtime.env",
  );
  // Load machine-local defaults, but let explicit process env overrides win.
  dotenv.config({ path: localEnvPath });

  const port = Number(process.env.AL_DESKTOP_COMPANION_PORT || "4317");
  const pollIntervalMs = Number(process.env.AL_DESKTOP_COMPANION_POLL_INTERVAL_MS || "15000");
  const codexTimeoutMs = Number(process.env.AL_DESKTOP_CODEX_TIMEOUT_MS || "1800000");
  const outputRoot = path.resolve(
    alRoot,
    process.env.AL_OUTPUT_ROOT || "C:\\Users\\adamd\\Desktop\\al-output",
  );
  const relayApiBase = (
    process.env.AL_CANONICAL_ORIGIN ||
    process.env.AL_REMOTE_BRIDGE_API_BASE ||
    "https://app.borelandops.com"
  )
    .trim()
    .replace(/\/+$/, "");

  const companionId = sanitizeCompanionId(
    process.env.AL_DESKTOP_COMPANION_ID || `${os.hostname()}-desktop-companion`,
  );

  return {
    alRoot,
    localEnvPath,
    relayApiBase,
    remoteBridgeSecret:
      process.env.AL_REMOTE_BRIDGE_SECRET?.trim() ||
      process.env.REMOTE_BRIDGE_SHARED_SECRET?.trim() ||
      "",
    companionId,
    port: Number.isFinite(port) && port > 0 ? port : 4317,
    pathRegistryFile: path.resolve(
      alRoot,
      process.env.AL_DESKTOP_ALLOWED_PATHS_FILE ||
        "./.local-secrets/desktop-companion.paths.json",
    ),
    outputRoot,
    codexOutputRoot: path.resolve(outputRoot, "codex"),
    jobLedgerRoot: path.resolve(alRoot, "./.tmp/desktop-companion-jobs"),
    statusFile: path.resolve(alRoot, "./.tmp/desktop-companion-status.json"),
    pollIntervalMs: Number.isFinite(pollIntervalMs) && pollIntervalMs >= 1000
      ? pollIntervalMs
      : 15000,
    codexCommand: process.env.AL_DESKTOP_CODEX_COMMAND?.trim() || "codex",
    codexModel: process.env.AL_DESKTOP_CODEX_MODEL?.trim() || "gpt-5.5",
    codexTimeoutMs: Number.isFinite(codexTimeoutMs) && codexTimeoutMs >= 60000
      ? codexTimeoutMs
      : 1800000,
    playwrightRoot: path.resolve(
      process.env.AL_DESKTOP_PLAYWRIGHT_ROOT ||
        "C:\\Users\\adamd\\Desktop\\Sentinel\\node_modules\\playwright",
    ),
    wrenchReadyLogoPath: path.resolve(
      process.env.WRENCHREADY_LOGO_PATH ||
        "C:\\Users\\adamd\\Desktop\\Simon\\wrenchreadymobile.com\\public\\wr-logo-full.png",
    ),
    legacyBridgeUrl: (
      process.env.AL_LEGACY_BRIDGE_URL ||
      process.env.AL_BRIDGE_URL ||
      "http://127.0.0.1:3141"
    ).trim().replace(/\/+$/, ""),
  };
}
