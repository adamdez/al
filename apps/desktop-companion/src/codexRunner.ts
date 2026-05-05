import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  type DesktopCompanionConfig,
} from "./config.js";
import {
  assertAllowedPath,
  type DesktopPathRegistry,
} from "./pathRegistry.js";

interface CodexTaskInput {
  prompt?: unknown;
  task?: unknown;
  cwd?: unknown;
  workspace?: unknown;
  model?: unknown;
  json?: unknown;
}

interface CodexJobLedger {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  requestName: string;
  requestedAt: string;
  startedAt?: string;
  completedAt?: string;
  cwd?: string;
  model?: string;
  promptPreview?: string;
  command?: string;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  artifactDir: string;
  lastMessagePath: string;
  stdoutPath: string;
  stderrPath: string;
  error?: string;
}

export interface CodexLocalTaskResult {
  ok: boolean;
  jobId: string;
  status: "done" | "failed";
  cwd: string;
  model: string;
  artifactDir: string;
  lastMessagePath: string;
  stdoutPath: string;
  stderrPath: string;
  exitCode: number | null;
  lastMessage: string;
  error?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeId(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
}

function asNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`codex_local_task requires a non-empty ${fieldName}.`);
  }
  return value.trim();
}

function resolveWorkspace(
  registry: DesktopPathRegistry,
  input: CodexTaskInput,
): string {
  if (typeof input.cwd === "string" && input.cwd.trim()) {
    return assertAllowedPath(registry, input.cwd.trim());
  }

  if (typeof input.workspace === "string" && input.workspace.trim()) {
    const workspaceName = input.workspace.trim();
    const mappedPath = registry.workspaceMap[workspaceName];
    if (!mappedPath) {
      throw new Error(`Unknown desktop companion workspace: ${workspaceName}`);
    }
    return assertAllowedPath(registry, mappedPath);
  }

  return assertAllowedPath(registry, "C:\\Users\\adamd");
}

function quoteCmdArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

function resolveCodexInvocation(config: DesktopCompanionConfig): {
  command: string;
  argsPrefix: string[];
  displayCommand: string;
} {
  const configured = config.codexCommand.trim();
  const appData = process.env.APPDATA || "";
  const npmPowerShellShim = appData ? path.join(appData, "npm", "codex.ps1") : "";

  if (
    process.platform === "win32" &&
    configured.toLowerCase() === "codex" &&
    npmPowerShellShim &&
    existsSync(npmPowerShellShim)
  ) {
    return {
      command: "powershell.exe",
      argsPrefix: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", npmPowerShellShim],
      displayCommand: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${quoteCmdArg(npmPowerShellShim)}`,
    };
  }

  return {
    command: configured,
    argsPrefix: [],
    displayCommand: configured,
  };
}

async function writeLedger(config: DesktopCompanionConfig, ledger: CodexJobLedger): Promise<void> {
  await fs.mkdir(config.jobLedgerRoot, { recursive: true });
  await fs.writeFile(
    path.join(config.jobLedgerRoot, `${ledger.id}.json`),
    JSON.stringify(ledger, null, 2),
    "utf8",
  );
}

async function readTextIfPresent(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

export function probeCodexCli(config: DesktopCompanionConfig): {
  ok: boolean;
  status: string;
  detail: string;
} {
  const invocation = resolveCodexInvocation(config);
  const result = spawnSync(invocation.command, [...invocation.argsPrefix, "--version"], {
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true,
  });

  if (result.error) {
    return {
      ok: false,
      status: "unavailable",
      detail: result.error.message,
    };
  }

  if (result.status !== 0) {
    return {
      ok: false,
      status: "failed",
      detail: (result.stderr || result.stdout || `codex --version exited ${result.status}`).trim(),
    };
  }

  return {
    ok: true,
    status: "available",
    detail: (result.stdout || result.stderr || "codex is available").trim(),
  };
}

export async function readLatestCodexLedger(config: DesktopCompanionConfig): Promise<{
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
}> {
  try {
    const entries = await fs.readdir(config.jobLedgerRoot, { withFileTypes: true });
    const ledgers = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
        .map(async (entry) => {
          try {
            const raw = await fs.readFile(path.join(config.jobLedgerRoot, entry.name), "utf8");
            return JSON.parse(raw.replace(/^\uFEFF/, "")) as CodexJobLedger;
          } catch {
            return null;
          }
        }),
    );
    const readableLedgers = ledgers.filter((ledger): ledger is CodexJobLedger => Boolean(ledger));

    const successes = readableLedgers
      .filter((ledger) => ledger.status === "done" && ledger.completedAt)
      .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
    const failures = readableLedgers
      .filter((ledger) => ledger.status === "failed" && ledger.completedAt)
      .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));

    return {
      lastSuccessAt: successes[0]?.completedAt || null,
      lastFailureAt: failures[0]?.completedAt || null,
    };
  } catch {
    return {
      lastSuccessAt: null,
      lastFailureAt: null,
    };
  }
}

export async function runCodexLocalTask(input: {
  requestId: string;
  requestName: string;
  requestInput: CodexTaskInput;
  config: DesktopCompanionConfig;
  registry: DesktopPathRegistry;
}): Promise<CodexLocalTaskResult> {
  const prompt = asNonEmptyString(
    input.requestInput.prompt ?? input.requestInput.task,
    "prompt",
  );
  const cwd = resolveWorkspace(input.registry, input.requestInput);
  const model = typeof input.requestInput.model === "string" && input.requestInput.model.trim()
    ? input.requestInput.model.trim()
    : input.config.codexModel;
  const jobId = safeId(`${new Date().toISOString()}-${input.requestId}`) || safeId(input.requestId);
  const artifactDir = path.join(input.config.codexOutputRoot, jobId);
  const lastMessagePath = path.join(artifactDir, "last-message.md");
  const stdoutPath = path.join(artifactDir, "codex.stdout.jsonl");
  const stderrPath = path.join(artifactDir, "codex.stderr.log");

  await fs.mkdir(artifactDir, { recursive: true });

  const args = [
    "exec",
    "--model",
    model,
    "-C",
    cwd,
    "--output-last-message",
    lastMessagePath,
    "--json",
    "--sandbox",
    "danger-full-access",
    "--dangerously-bypass-approvals-and-sandbox",
    prompt,
  ];
  const invocation = resolveCodexInvocation(input.config);
  const command = `${invocation.displayCommand} ${args.map(quoteCmdArg).join(" ")}`;
  const ledger: CodexJobLedger = {
    id: jobId,
    status: "running",
    requestName: input.requestName,
    requestedAt: nowIso(),
    startedAt: nowIso(),
    cwd,
    model,
    promptPreview: prompt.slice(0, 500),
    command,
    artifactDir,
    lastMessagePath,
    stdoutPath,
    stderrPath,
  };
  await writeLedger(input.config, ledger);

  return await new Promise<CodexLocalTaskResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let completed = false;

    const child = spawn(invocation.command, [...invocation.argsPrefix, ...args], {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const timeout = setTimeout(() => {
      if (!completed) {
        child.kill();
      }
    }, input.config.codexTimeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", async (error) => {
      completed = true;
      clearTimeout(timeout);
      await fs.writeFile(stdoutPath, stdout, "utf8").catch(() => undefined);
      await fs.writeFile(stderrPath, `${stderr}${error.message}`, "utf8").catch(() => undefined);
      ledger.status = "failed";
      ledger.completedAt = nowIso();
      ledger.error = error.message;
      await writeLedger(input.config, ledger).catch(() => undefined);
      resolve({
        ok: false,
        jobId,
        status: "failed",
        cwd,
        model,
        artifactDir,
        lastMessagePath,
        stdoutPath,
        stderrPath,
        exitCode: null,
        lastMessage: "",
        error: error.message,
      });
    });

    child.on("close", async (code, signal) => {
      completed = true;
      clearTimeout(timeout);
      await fs.writeFile(stdoutPath, stdout, "utf8").catch(() => undefined);
      await fs.writeFile(stderrPath, stderr, "utf8").catch(() => undefined);
      const lastMessage = (await readTextIfPresent(lastMessagePath)).trim();
      const timedOut =
        code === null &&
        signal !== null &&
        input.config.codexTimeoutMs > 0;
      const ok = code === 0 && !timedOut;
      ledger.status = ok ? "done" : "failed";
      ledger.completedAt = nowIso();
      ledger.exitCode = code;
      ledger.signal = signal;
      if (!ok) {
        ledger.error = timedOut
          ? `Codex job timed out after ${input.config.codexTimeoutMs}ms.`
          : (stderr.trim() || `Codex exited with code ${code}.`);
      }
      await writeLedger(input.config, ledger).catch(() => undefined);

      resolve({
        ok,
        jobId,
        status: ok ? "done" : "failed",
        cwd,
        model,
        artifactDir,
        lastMessagePath,
        stdoutPath,
        stderrPath,
        exitCode: code,
        lastMessage,
        error: ledger.error,
      });
    });
  });
}
