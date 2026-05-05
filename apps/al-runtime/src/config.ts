import path from "node:path";
import { existsSync } from "node:fs";
import dotenv from "dotenv";

export type AuthorityLevel =
  | "info"
  | "recommend"
  | "execute_if_safe"
  | "human_approval_required";

export interface RuntimeConfig {
  alRoot: string;
  dbPath: string;
  localEnvPath: string;
  sentinelRoot: string;
  orchestrationProvider: "mock" | "openai";
  openAiApiKey: string | null;
  openAiBaseUrl: string;
  delegationProjectRefPath: string;
  delegationFunctionSourcePath: string;
  delegationContractNotePath: string;
  delegationFunctionSlug: string;
  delegationEvidenceStalenessDays: number;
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
      throw new Error("Could not find AL root. Expected CLAUDE.md and apps/al-runtime.");
    }

    current = parent;
  }
}

export function loadConfig(): RuntimeConfig {
  const alRoot = findAlRoot(process.cwd());
  dotenv.config({ path: path.join(alRoot, ".env") });
  const sentinelRoot = path.resolve(
    alRoot,
    process.env.AL_SENTINEL_ROOT || "../Sentinel",
  );
  const evidenceStalenessDays = Number(process.env.AL_DELEGATION_EVIDENCE_STALENESS_DAYS || "3");

  return {
    alRoot,
    dbPath: path.resolve(alRoot, process.env.AL_DB_PATH || "./al.sqlite"),
    localEnvPath: path.resolve(
      alRoot,
      process.env.AL_LOCAL_ENV_PATH || "./.local-secrets/al-runtime.env",
    ),
    sentinelRoot,
    orchestrationProvider:
      process.env.AL_ORCHESTRATION_PROVIDER === "openai" ? "openai" : "mock",
    openAiApiKey: process.env.OPENAI_API_KEY || null,
    openAiBaseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    delegationProjectRefPath: path.resolve(
      sentinelRoot,
      process.env.AL_DELEGATION_PROJECT_REF_PATH || "./supabase/.temp/project-ref",
    ),
    delegationFunctionSourcePath: path.resolve(
      sentinelRoot,
      process.env.AL_DELEGATION_FUNCTION_SOURCE_PATH || "./supabase/functions/al-delegate/index.ts",
    ),
    delegationContractNotePath: path.resolve(
      alRoot,
      process.env.AL_DELEGATION_CONTRACT_NOTE_PATH ||
        "./docs/constitution/async-delegation-contract-boundary.md",
    ),
    delegationFunctionSlug: process.env.AL_DELEGATION_FUNCTION_SLUG || "al-delegate",
    delegationEvidenceStalenessDays:
      Number.isFinite(evidenceStalenessDays) && evidenceStalenessDays > 0
        ? evidenceStalenessDays
        : 3,
  };
}

export const AUTHORITY_LEVELS: Record<
  AuthorityLevel,
  { label: string; description: string }
> = {
  info: {
    label: "Info",
    description: "Read-only context and observation.",
  },
  recommend: {
    label: "Recommend",
    description: "Board recommendation with no execution.",
  },
  execute_if_safe: {
    label: "Execute If Safe",
    description: "Reserved for bounded, reversible actions when tools are connected.",
  },
  human_approval_required: {
    label: "Human Approval Required",
    description: "Anything material, irreversible, or unclear.",
  },
};
