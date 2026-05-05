import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { RuntimeConfig } from "./config.js";
import { defaultOwnerForBusiness } from "./ceoIdentity.js";

type BusinessId = "dominion" | "wrenchready";

interface ExternalCriticalDoc {
  businessId: BusinessId;
  sourcePath: string;
  fileName: string;
  extension: string;
  lastModifiedAt: string;
  sizeBytes: number;
  promoted: boolean;
}

interface PromotedSourceIndex {
  byPath: Set<string>;
  bySha256: Set<string>;
}

export interface BusinessDocumentGovernance {
  businessId: BusinessId;
  owner: string;
  sourceRoots: string[];
  scannedFileCount: number;
  criticalDocCount: number;
  promotedCriticalDocCount: number;
  missingCriticalDocCount: number;
  missingCriticalDocs: ExternalCriticalDoc[];
}

export interface DocumentGovernanceReport {
  scannedAt: string;
  vaultRoot: string;
  promotedSourceDocCount: number;
  totalMissingCriticalDocs: number;
  business: BusinessDocumentGovernance[];
  nextActions: string[];
}

const DOC_EXTENSIONS = new Set([".docx", ".doc", ".pdf"]);
const CRITICAL_DOC_NAME_PATTERN =
  /(?:^|[^a-z0-9])(plan|strategy|doctrine|pre[-_ ]?mortem|launch|investor|tech[-_ ]?stack|blueprint|thesis|constitution|playbook)(?:[^a-z0-9]|$)/i;
const SKIP_DIR_NAMES = new Set([
  ".git",
  "node_modules",
  ".venv",
  "dist",
  "build",
  ".next",
  ".cursor",
  ".claude",
  "__pycache__",
]);

function normalizePath(value: string): string {
  return path.normalize(value).toLowerCase();
}

function parseRootsFromEnv(
  envValue: string | undefined,
  fallbackRoots: string[],
): string[] {
  if (!envValue || envValue.trim().length === 0) {
    return fallbackRoots;
  }

  return envValue
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

function businessSourceRoots(config: RuntimeConfig): Record<BusinessId, string[]> {
  return {
    dominion: parseRootsFromEnv(
      process.env.AL_DOMINION_SOURCE_ROOTS,
      ["C:\\Users\\adamd\\Desktop\\dominion", "C:\\Users\\adamd\\Desktop\\Sentinel\\docs"],
    ),
    wrenchready: parseRootsFromEnv(
      process.env.AL_WRENCHREADY_SOURCE_ROOTS,
      ["C:\\Users\\adamd\\Desktop\\Simon"],
    ),
  };
}

function resolveVaultRoot(config: RuntimeConfig): string {
  const configured = process.env.AL_VAULT_PATH?.trim();
  if (configured) {
    return path.resolve(config.alRoot, configured);
  }

  return path.resolve(config.alRoot, "../al-boreland-vault");
}

async function recursivelyListFiles(rootPath: string): Promise<string[]> {
  const output: string[] = [];

  async function walk(currentPath: string): Promise<void> {
    const entries = await fs
      .readdir(currentPath, { withFileTypes: true, encoding: "utf8" })
      .catch(() => null);
    if (!entries) {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name.toLowerCase())) {
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (entry.isFile()) {
        output.push(fullPath);
      }
    }
  }

  await walk(rootPath);
  return output;
}

async function collectPromotedSourceDocs(vaultRoot: string): Promise<PromotedSourceIndex> {
  const byPath = new Set<string>();
  const bySha256 = new Set<string>();
  const markdownFiles = (await recursivelyListFiles(vaultRoot)).filter(
    (filePath) => path.extname(filePath).toLowerCase() === ".md",
  );

  for (const markdownFile of markdownFiles) {
    let content = "";
    try {
      content = await fs.readFile(markdownFile, "utf8");
    } catch {
      continue;
    }

    const match = content.match(/^source_doc:\s*["']?(.+?)["']?\s*$/m);
    if (match && match[1]) {
      byPath.add(normalizePath(match[1].trim()));
    }

    const hashMatch = content.match(/^source_doc_sha256:\s*["']?([a-fA-F0-9]{64})["']?\s*$/m);
    if (hashMatch && hashMatch[1]) {
      bySha256.add(hashMatch[1].toLowerCase());
    }
  }

  return {
    byPath,
    bySha256,
  };
}

function isCriticalDoc(filePath: string): boolean {
  const extension = path.extname(filePath).toLowerCase();
  if (!DOC_EXTENSIONS.has(extension)) {
    return false;
  }

  return CRITICAL_DOC_NAME_PATTERN.test(path.basename(filePath));
}

async function sha256File(filePath: string): Promise<string | null> {
  try {
    const buffer = await fs.readFile(filePath);
    return createHash("sha256").update(buffer).digest("hex");
  } catch {
    return null;
  }
}

async function inspectBusinessDocs(input: {
  businessId: BusinessId;
  sourceRoots: string[];
  promotedSourceDocs: PromotedSourceIndex;
}): Promise<BusinessDocumentGovernance> {
  const scannedPaths = new Set<string>();
  const criticalDocs: ExternalCriticalDoc[] = [];

  for (const sourceRoot of input.sourceRoots) {
    const files = await recursivelyListFiles(sourceRoot);
    for (const filePath of files) {
      scannedPaths.add(filePath);

      if (!isCriticalDoc(filePath)) {
        continue;
      }

      let stats: Awaited<ReturnType<typeof fs.stat>> | null = null;
      try {
        stats = await fs.stat(filePath);
      } catch {
        stats = null;
      }

      const normalized = normalizePath(filePath);
      const fileHash = await sha256File(filePath);
      const promoted =
        input.promotedSourceDocs.byPath.has(normalized) ||
        (!!fileHash && input.promotedSourceDocs.bySha256.has(fileHash.toLowerCase()));

      criticalDocs.push({
        businessId: input.businessId,
        sourcePath: filePath,
        fileName: path.basename(filePath),
        extension: path.extname(filePath).toLowerCase(),
        lastModifiedAt: stats?.mtime.toISOString() || "unknown",
        sizeBytes: stats?.size || 0,
        promoted,
      });
    }
  }

  const missing = criticalDocs
    .filter((doc) => !doc.promoted)
    .sort((left, right) => left.fileName.localeCompare(right.fileName));

  return {
    businessId: input.businessId,
    owner: defaultOwnerForBusiness(input.businessId),
    sourceRoots: input.sourceRoots,
    scannedFileCount: scannedPaths.size,
    criticalDocCount: criticalDocs.length,
    promotedCriticalDocCount: criticalDocs.length - missing.length,
    missingCriticalDocCount: missing.length,
    missingCriticalDocs: missing,
  };
}

export async function inspectDocumentGovernance(
  config: RuntimeConfig,
): Promise<DocumentGovernanceReport> {
  const scannedAt = new Date().toISOString();
  const vaultRoot = resolveVaultRoot(config);
  const promotedSourceDocs = await collectPromotedSourceDocs(vaultRoot);
  const sourceRoots = businessSourceRoots(config);

  const dominion = await inspectBusinessDocs({
    businessId: "dominion",
    sourceRoots: sourceRoots.dominion,
    promotedSourceDocs,
  });
  const wrenchready = await inspectBusinessDocs({
    businessId: "wrenchready",
    sourceRoots: sourceRoots.wrenchready,
    promotedSourceDocs,
  });

  const business = [dominion, wrenchready];
  const totalMissingCriticalDocs = business.reduce(
    (sum, item) => sum + item.missingCriticalDocCount,
    0,
  );

  const nextActions: string[] = [];
  for (const item of business) {
    if (item.missingCriticalDocCount > 0) {
      nextActions.push(
        `Act now (${item.owner}): promote ${item.missingCriticalDocCount} critical ${item.businessId} source doc(s) into canonical markdown so governance is not dependent on founder memory.`,
      );
    }
  }

  if (nextActions.length === 0) {
    nextActions.push(
      "No unpromoted critical external strategy docs detected for Jerry or Tom.",
    );
  }

  return {
    scannedAt,
    vaultRoot,
    promotedSourceDocCount: promotedSourceDocs.byPath.size,
    totalMissingCriticalDocs,
    business,
    nextActions,
  };
}
