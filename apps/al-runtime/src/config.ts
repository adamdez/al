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

  return {
    alRoot,
    dbPath: path.resolve(alRoot, process.env.AL_DB_PATH || "./al.sqlite"),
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
