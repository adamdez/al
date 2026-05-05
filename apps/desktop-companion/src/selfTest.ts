import fs from "node:fs/promises";
import path from "node:path";
import {
  type DesktopCompanionConfig,
} from "./config.js";
import {
  assertAllowedPath,
  type DesktopPathRegistry,
} from "./pathRegistry.js";

export interface DesktopSelfTestResult {
  ok: boolean;
  companionId: string;
  observedAt: string;
  artifactPath: string;
  relayConfigured: boolean;
  checkedPaths: {
    al: string;
    controlCenter: string;
    vault: string;
    outputRoot: string;
  };
}

export async function runDesktopSelfTest(
  config: DesktopCompanionConfig,
  registry: DesktopPathRegistry,
): Promise<DesktopSelfTestResult> {
  const observedAt = new Date().toISOString();
  const outputRoot = assertAllowedPath(registry, config.outputRoot);
  const alRoot = assertAllowedPath(registry, config.alRoot);
  const controlCenterRoot = assertAllowedPath(
    registry,
    registry.workspaceMap["al-control-center"] || "C:\\Users\\adamd\\Desktop\\al-control-center",
  );
  const vaultRoot = assertAllowedPath(
    registry,
    registry.workspaceMap["al-boreland-vault"] || "C:\\Users\\adamd\\Desktop\\al-boreland-vault",
  );

  const artifactDir = path.join(outputRoot, "desktop-companion", "smoke");
  await fs.mkdir(artifactDir, { recursive: true });

  const artifactPath = path.join(
    artifactDir,
    `desktop-companion-smoke-${observedAt.replace(/[:.]/g, "-")}.json`,
  );

  const payload: DesktopSelfTestResult = {
    ok: true,
    companionId: config.companionId,
    observedAt,
    artifactPath,
    relayConfigured: Boolean(config.remoteBridgeSecret),
    checkedPaths: {
      al: alRoot,
      controlCenter: controlCenterRoot,
      vault: vaultRoot,
      outputRoot,
    },
  };

  await fs.writeFile(artifactPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await fs.mkdir(path.dirname(config.statusFile), { recursive: true });
  await fs.writeFile(config.statusFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  return payload;
}
