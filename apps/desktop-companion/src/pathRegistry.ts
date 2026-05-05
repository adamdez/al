import fs from "node:fs/promises";
import path from "node:path";

export interface DesktopPathRegistry {
  allowedRoots: string[];
  workspaceMap: Record<string, string>;
}

function normalizeAbsolutePath(input: string): string {
  if (!path.isAbsolute(input)) {
    throw new Error(`Desktop companion paths must be absolute. Received "${input}".`);
  }
  return path.resolve(input);
}

export async function loadPathRegistry(filePath: string): Promise<DesktopPathRegistry> {
  const raw = await fs.readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as {
    allowedRoots?: unknown;
    workspaceMap?: unknown;
  };

  if (!Array.isArray(parsed.allowedRoots) || parsed.allowedRoots.length === 0) {
    throw new Error("Desktop companion path registry is missing allowedRoots.");
  }

  const allowedRoots = parsed.allowedRoots.map((entry) => {
    if (typeof entry !== "string" || !entry.trim()) {
      throw new Error("Desktop companion allowedRoots entries must be non-empty strings.");
    }
    return normalizeAbsolutePath(entry.trim());
  });

  const workspaceMapRecord =
    parsed.workspaceMap && typeof parsed.workspaceMap === "object" && !Array.isArray(parsed.workspaceMap)
      ? (parsed.workspaceMap as Record<string, unknown>)
      : {};

  const workspaceMap = Object.fromEntries(
    Object.entries(workspaceMapRecord).map(([key, value]) => {
      if (typeof value !== "string" || !value.trim()) {
        throw new Error(`Workspace "${key}" must map to a non-empty absolute path.`);
      }
      return [key, normalizeAbsolutePath(value.trim())];
    }),
  );

  return {
    allowedRoots,
    workspaceMap,
  };
}

export function isAllowedPath(registry: DesktopPathRegistry, targetPath: string): boolean {
  const normalizedTarget = path.resolve(targetPath).toLowerCase();
  return registry.allowedRoots.some((root) => {
    const normalizedRoot = path.resolve(root).toLowerCase();
    return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}${path.sep.toLowerCase()}`);
  });
}

export function assertAllowedPath(registry: DesktopPathRegistry, targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!isAllowedPath(registry, resolved)) {
    throw new Error(`Path is outside desktop companion allowlist: ${resolved}`);
  }
  return resolved;
}
