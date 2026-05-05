import fs from "node:fs/promises";
import crypto from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import dotenv from "dotenv";
import type { Database } from "sql.js";
import type { RuntimeConfig } from "./config.js";
import { defaultOwnerForBusiness, normalizeOwnerLabel } from "./ceoIdentity.js";
import {
  createRun,
  getLatestDelegationBoundaryCheck,
  getLatestDelegationConfirmations,
  getRunByExternalRef,
  listReviewDebts,
  refreshLaneAccessContracts,
  recordDelegationBoundaryCheck,
  recordDelegationConfirmation,
  setToolRuntimeState,
  touchLaneVerification,
  touchToolVerification,
  type DelegationBoundaryCheckRecord,
  type DelegationConfirmationRecord,
  type DelegationConfirmationStatus,
  type ReviewDebtRecord,
  updateRun,
  upsertReviewDebt,
} from "./repository.js";

const execFile = promisify(execFileCallback);

type RemoteJobStatus = "pending" | "running" | "done" | "error";
type DispatchExpectedDirection = "increase" | "decrease" | "hold";
type RemoteJobLineage =
  | "current-supported"
  | "current-unsupported"
  | "legacy-known"
  | "legacy-ignored";
type RemoteJobFlag =
  | "failed-sync"
  | "stale-open"
  | "orphaned"
  | "manual-confirmation-needed"
  | "missing-consequential-metadata"
  | "incomplete-review-data";
type RemoteJobAgeBucket = "0-15m" | "16-60m" | "1-24h" | "24h+";
type BoundaryContractStatus =
  | "evidence-backed-healthy"
  | "evidence-stale"
  | "remote-contract-drift-suspected"
  | "unknown";
type DispatchSourceTool =
  | "delegate_to_ceo"
  | "cursor_agent"
  | "cowork_task"
  | "crew_run"
  | "browser_commerce_design";
type DispatchSourceType = "run";

interface DispatchMetadata {
  review_required: boolean;
  business_id: string | null;
  owner: string | null;
  change_under_review?: string;
  intended_business_outcome?: string;
  primary_metric?: string;
  expected_direction?: DispatchExpectedDirection;
  minimum_meaningful_delta?: number;
  source_type: DispatchSourceType;
  source_tool: DispatchSourceTool;
  runtime_ref_hint: string;
  comparison_window?: string;
  risk_trust_compliance_notes?: string;
  actor?: string;
  lane_id?: string;
  authority_level?: string;
  board_feed_impact?: string;
}

interface ParsedJobContext {
  freeform_context?: string | null;
  raw_context?: string;
  domain?: string;
  repo?: string;
  model?: string;
  business_id?: string | null;
  task_class?: string;
  summary?: string;
  preferred_execution_path?: string;
  selected_execution_path?: string;
  fallback_execution_path?: string | null;
  hosted_browser_status?: string;
  missing_access?: string[] | string;
  bridge_connected?: boolean;
  review_checkpoint_required?: boolean;
  execution_status?: string;
  hosted_execution_error?: string;
  tool_use_id?: string;
  dispatch_metadata?: Partial<DispatchMetadata>;
  repair_history?: Array<Record<string, unknown>>;
}

interface RemoteAlJob {
  id: number;
  job_type: string;
  ceo_id: string | null;
  ceo_name: string | null;
  task: string;
  context: string | null;
  status: RemoteJobStatus;
  result: string | null;
  error_msg: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  triggered_by: string | null;
}

interface RemoteJobFetchResult {
  jobs: RemoteAlJob[];
  warning: string | null;
}

interface SyncClassification {
  sourceTool: DispatchSourceTool;
  sourceType: DispatchSourceType;
  businessId: string | null;
  owner: string;
  reviewRequired: boolean;
  runtimeRefHint: string;
  metadataComplete: boolean;
  missingFields: string[];
  invalidReason: string | null;
  incompleteReason: string | null;
  changeUnderReview: string;
  intendedBusinessOutcome: string;
  primaryMetric: string;
  expectedDirection: DispatchExpectedDirection;
  minimumMeaningfulDelta: number;
  comparisonWindow: string | null;
  riskTrustComplianceNotes: string | null;
}

interface RemoteJobHealthRecord {
  externalRef: string;
  jobType: string;
  ceoId: string | null;
  businessId: string | null;
  status: RemoteJobStatus;
  createdAt: string;
  lineage: RemoteJobLineage;
  flags: RemoteJobFlag[];
  ageBucket: RemoteJobAgeBucket;
}

export interface ChatActionSyncSummary {
  attempted: boolean;
  warning: string | null;
  fetched: number;
  createdRuns: number;
  updatedRuns: number;
  syncedCompleteReviewDebt: number;
  syncedIncompleteReviewDebt: number;
  jobsSkippedDueMissingConsequentialMetadata: number;
  jobsFailedInvalidDispatchContract: number;
  skipped: number;
  errors: string[];
}

export interface ChatSyncHealth {
  attempted: boolean;
  warning: string | null;
  currentSupportedJobs: number;
  currentUnsupportedJobs: number;
  legacyKnownJobs: number;
  legacyIgnoredJobs: number;
  liveUnsyncedJobs: number;
  staleOpenJobs: number;
  manualConfirmationNeededJobs: number;
  missingConsequentialMetadata: number;
  syncedIncompleteReviewData: number;
  failedSyncAttempts: number;
  orphanedAccountabilityRows: number;
  lineageBreakdown: Array<{ lineage: RemoteJobLineage; count: number }>;
  ageBreakdown: Array<{ bucket: RemoteJobAgeBucket; count: number }>;
  oldestByFlag: Array<{
    flag: RemoteJobFlag;
    externalRef: string;
    status: RemoteJobStatus;
    createdAt: string;
  }>;
  liveRiskExamples: string[];
  legacyResidueExamples: string[];
  nextActions: string[];
  oldestOpenRemoteJob: {
    externalRef: string;
    jobType: string;
    status: RemoteJobStatus;
    createdAt: string;
  } | null;
}

export interface DelegationBoundaryHealthItem {
  externalRef: string;
  ceoId: string | null;
  lineage: RemoteJobLineage;
  status: RemoteJobStatus;
  ageBucket: RemoteJobAgeBucket;
  idClassification: "active-canonical" | "legacy-supported" | "deprecated-locally";
  action:
    | "safe_to_wait"
    | "needs_confirmation"
    | "confirmed_waiting"
    | "confirmed_good"
    | "confirmed_failed"
    | "sync_needed"
    | "legacy_only";
  note: string;
  latestConfirmation: DelegationConfirmationRecord | null;
}

export interface DelegationBoundaryHealth {
  attempted: boolean;
  warning: string | null;
  contractStatus: BoundaryContractStatus;
  lastVerifiedAt: string | null;
  remoteFunctionStatus: string | null;
  remoteFunctionVersion: number | null;
  remoteVerifyJwt: boolean | null;
  remoteUpdatedAt: string | null;
  localSourceFresh: boolean;
  contractNoteCurrent: boolean;
  driftSuspected: boolean;
  currentCanonicalJobs: number;
  canonicalWaitingWithinSlaJobs: number;
  canonicalNeedsConfirmationJobs: number;
  canonicalConfirmedWaitingJobs: number;
  canonicalConfirmedGoodJobs: number;
  canonicalConfirmedFailedJobs: number;
  legacyResidueJobs: number;
  syncMismatchJobs: number;
  deprecatedIdUsageSeenJobs: number;
  activeCanonicalIds: string[];
  legacySupportedIds: string[];
  deprecatedLocallyIds: string[];
  nextActions: string[];
  items: DelegationBoundaryHealthItem[];
}

export interface VerifyDelegationBoundaryResult {
  check: DelegationBoundaryCheckRecord;
  contractStatus: BoundaryContractStatus;
}

export interface ConfirmDelegationBoundaryInput {
  jobRef?: string;
  jobId?: number;
  status: DelegationConfirmationStatus;
  actor: string;
  note: string;
}

export interface ConfirmDelegationBoundaryResult {
  confirmation: DelegationConfirmationRecord;
  syncSummary: ChatActionSyncSummary;
}

export interface RepairChatJobInput {
  jobId: number;
  actor: string;
  reason: string;
  businessId?: string | null;
  owner?: string;
  changeUnderReview?: string;
  intendedBusinessOutcome?: string;
  primaryMetric?: string;
  expectedDirection?: DispatchExpectedDirection;
  minimumMeaningfulDelta?: number;
  comparisonWindow?: string | null;
  riskTrustComplianceNotes?: string | null;
  laneId?: string | null;
  authorityLevel?: string | null;
  boardFeedImpact?: string | null;
}

export interface RepairChatJobResult {
  jobId: number;
  externalRef: string;
  reviewRequired: boolean;
  syncSummary: ChatActionSyncSummary;
  repairedMetadata: Partial<DispatchMetadata>;
}

const KNOWN_LEGACY_CEO_IDS = new Set([
  "dominion-marketing",
  "tina",
  "tina-ai-tax-agent",
  "personal-life",
  "personal",
]);
const ACTIVE_CANONICAL_REMOTE_IDS = ["dominion-homes", "wrenchready"] as const;
const LEGACY_SUPPORTED_REMOTE_IDS = [
  "dominion-marketing",
  "wrenchready-marketing",
  "tina",
  "personal",
] as const;
const LEGACY_IGNORE_MS = 30 * 24 * 60 * 60 * 1000;
const STALE_OPEN_JOB_MS = 24 * 60 * 60 * 1000;
const UNSYNCED_JOB_ACTION_MS = 15 * 60 * 1000;
const HOSTED_BROWSER_EXECUTION_PATH =
  "hosted:browserbase_stagehand_browser_vendor_cart_review";
const HOSTED_BROWSER_TOOL_IDS = [
  "browserbase-hosted-browser",
  "stagehand-browser-runtime",
] as const;

function truncate(value: string | null | undefined, limit = 240): string {
  if (!value) {
    return "";
  }

  return value.length > limit ? `${value.slice(0, limit - 3)}...` : value;
}

function parseSecrets(text: string): { supabaseUrl?: string; supabaseKey?: string } {
  const parsed = dotenv.parse(text);
  return {
    supabaseUrl:
      parsed.SUPABASE_URL || parsed.NEXT_PUBLIC_SUPABASE_URL || parsed.SUPABASE_PROJECT_URL,
    supabaseKey:
      parsed.SUPABASE_KEY ||
      parsed.SUPABASE_SERVICE_ROLE_KEY ||
      parsed.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

function sha256(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

async function readFileEvidence(filePath: string): Promise<{
  present: boolean;
  mtime: string | null;
  sha256: string | null;
}> {
  try {
    const [content, stats] = await Promise.all([
      fs.readFile(filePath, "utf8"),
      fs.stat(filePath),
    ]);
    return {
      present: true,
      mtime: stats.mtime.toISOString(),
      sha256: sha256(content),
    };
  } catch {
    return {
      present: false,
      mtime: null,
      sha256: null,
    };
  }
}

function isOlderThan(left: string | null, right: string | null, toleranceMs = 60_000): boolean {
  if (!left || !right) {
    return false;
  }

  return new Date(left).getTime() + toleranceMs < new Date(right).getTime();
}

function ageBucketForTimestamp(createdAt: string | null | undefined): RemoteJobAgeBucket {
  return ageBucketFor(createdAt || new Date(0).toISOString());
}

function boundaryContractStatusForCheck(
  check: DelegationBoundaryCheckRecord | null,
  stalenessDays: number,
): BoundaryContractStatus {
  if (!check) {
    return "unknown";
  }

  if (check.drift_suspected) {
    return "remote-contract-drift-suspected";
  }

  const ageInDays =
    (Date.now() - new Date(check.checked_at).getTime()) / (1000 * 60 * 60 * 24);
  if (ageInDays > stalenessDays) {
    return "evidence-stale";
  }

  return "evidence-backed-healthy";
}

async function runSupabaseJsonCommand(
  config: RuntimeConfig,
  args: string[],
): Promise<unknown> {
  const invocation =
    process.platform === "win32"
      ? await execFile("cmd.exe", ["/d", "/s", "/c", ["npx", "supabase", ...args].join(" ")], {
          cwd: config.sentinelRoot,
          env: {
            ...process.env,
          },
          timeout: 60_000,
          maxBuffer: 1024 * 1024 * 8,
        })
      : await execFile("npx", ["supabase", ...args], {
          cwd: config.sentinelRoot,
          env: {
            ...process.env,
          },
          timeout: 60_000,
          maxBuffer: 1024 * 1024 * 8,
        });

  return JSON.parse(invocation.stdout);
}

async function runSupabaseCommand(
  config: RuntimeConfig,
  args: string[],
): Promise<void> {
  if (process.platform === "win32") {
    await execFile("cmd.exe", ["/d", "/s", "/c", ["npx", "supabase", ...args].join(" ")], {
      cwd: config.sentinelRoot,
      env: {
        ...process.env,
      },
      timeout: 60_000,
      maxBuffer: 1024 * 1024 * 8,
    });
    return;
  }

  await execFile("npx", ["supabase", ...args], {
    cwd: config.sentinelRoot,
    env: {
      ...process.env,
    },
    timeout: 60_000,
    maxBuffer: 1024 * 1024 * 8,
  });
}

interface RemoteFunctionMetadata {
  slug: string;
  status: string;
  version: number | null;
  verifyJwt: boolean | null;
  updatedAt: string | null;
}

function extractRemoteFunctionMetadata(
  payload: unknown,
  functionSlug: string,
): RemoteFunctionMetadata | null {
  const items = Array.isArray(payload) ? payload : [];
  const match = items.find((item) => {
    if (!item || typeof item !== "object") {
      return false;
    }

    const value = item as Record<string, unknown>;
    return value.name === functionSlug || value.slug === functionSlug;
  });

  if (!match || typeof match !== "object") {
    return null;
  }

  const value = match as Record<string, unknown>;
  return {
    slug: String(value.name || value.slug || functionSlug),
    status: typeof value.status === "string" ? value.status : "UNKNOWN",
    version: typeof value.version === "number" ? value.version : null,
    verifyJwt:
      typeof value.verify_jwt === "boolean"
        ? value.verify_jwt
        : value.verify_jwt === null || value.verify_jwt === undefined
          ? null
          : Boolean(value.verify_jwt),
    updatedAt:
      typeof value.updated_at === "string"
        ? value.updated_at
        : typeof value.updatedAt === "string"
          ? value.updatedAt
          : null,
  };
}

function parseJobReference(input: ConfirmDelegationBoundaryInput): number {
  if (input.jobId !== undefined) {
    return input.jobId;
  }

  if (input.jobRef) {
    const match = /^supabase:al_job:(\d+)$/.exec(input.jobRef.trim());
    if (match) {
      return Number(match[1]);
    }
  }

  throw new Error("Use --job-ref supabase:al_job:<id> or --job-id <id>.");
}

function normalizeRunStatus(status: RemoteJobStatus): string {
  switch (status) {
    case "pending":
      return "open";
    case "running":
      return "in_progress";
    case "done":
      return "completed";
    case "error":
      return "blocked";
    default:
      return "open";
  }
}

function defaultOwner(businessId: string | null): string {
  return defaultOwnerForBusiness(businessId);
}

function ageInMs(createdAt: string): number {
  return Date.now() - new Date(createdAt).getTime();
}

function ageBucketFor(createdAt: string): RemoteJobAgeBucket {
  const age = ageInMs(createdAt);
  if (age <= 15 * 60 * 1000) {
    return "0-15m";
  }

  if (age <= 60 * 60 * 1000) {
    return "16-60m";
  }

  if (age <= 24 * 60 * 60 * 1000) {
    return "1-24h";
  }

  return "24h+";
}

function parseContext(context: string | null): ParsedJobContext {
  if (!context) {
    return {};
  }

  try {
    const parsed = JSON.parse(context);
    return parsed && typeof parsed === "object"
      ? (parsed as ParsedJobContext)
      : { raw_context: context };
  } catch {
    return { raw_context: context };
  }
}

function businessIdFromJob(job: RemoteAlJob, context: ParsedJobContext): string | null {
  if (typeof context.business_id === "string" && context.business_id.trim().length > 0) {
    return context.business_id;
  }

  if (job.job_type === "delegate_to_ceo") {
    if (job.ceo_id === "dominion-homes" || job.ceo_id === "dominion") {
      return "dominion";
    }

    if (job.ceo_id === "wrenchready") {
      return "wrenchready";
    }

    return null;
  }

  const repoOrDomain =
    typeof context.domain === "string"
      ? context.domain
      : typeof context.repo === "string"
        ? context.repo
        : "";
  const normalized = repoOrDomain.toLowerCase();

  if (normalized.includes("wrench")) {
    return "wrenchready";
  }

  if (normalized.includes("dominion")) {
    return "dominion";
  }

  return null;
}

function supportedSourceTool(job: RemoteAlJob): DispatchSourceTool | null {
  if (job.job_type === "delegate_to_ceo") {
    return "delegate_to_ceo";
  }

  if (job.job_type === "cursor_agent") {
    return "cursor_agent";
  }

  if (job.job_type === "cowork_task") {
    return "cowork_task";
  }

  if (job.job_type === "crew_run") {
    return "crew_run";
  }

  if (job.job_type === "browser_commerce_design") {
    return "browser_commerce_design";
  }

  return null;
}

function runTypeFromSourceTool(sourceTool: DispatchSourceTool): string {
  switch (sourceTool) {
    case "delegate_to_ceo":
      return "delegation";
    case "cursor_agent":
      return "agent_dispatch";
    case "cowork_task":
      return "bridge_task";
    case "crew_run":
      return "crew_dispatch";
    case "browser_commerce_design":
      return "browser_commerce_design";
  }
}

function looksConsequentialByHeuristic(job: RemoteAlJob, context: ParsedJobContext): boolean {
  if (job.job_type === "delegate_to_ceo" || job.job_type === "crew_run") {
    return false;
  }

  const combined = [
    job.task,
    typeof context.freeform_context === "string" ? context.freeform_context : "",
    typeof context.raw_context === "string" ? context.raw_context : "",
    typeof context.repo === "string" ? context.repo : "",
    typeof context.domain === "string" ? context.domain : "",
  ]
    .filter(Boolean)
    .join(" ");

  return /\bdeploy(?:ment)?|rollout|release|routing|board[- ]feed|dispatch|authority|approval|zone\s*[1-4]|permission|spend|budget|pricing|bid|lane status|service lane|capacity\b/i.test(
    combined,
  );
}

function classifyJob(
  job: RemoteAlJob,
  context: ParsedJobContext,
): SyncClassification | null {
  const sourceTool = supportedSourceTool(job);
  if (!sourceTool) {
    return null;
  }

  const metadata = context.dispatch_metadata || {};
  const businessId = metadata.business_id ?? businessIdFromJob(job, context);
  const owner = normalizeOwnerLabel(
    typeof metadata.owner === "string" && metadata.owner.trim().length > 0
      ? metadata.owner
      : defaultOwner(businessId),
    businessId,
  );
  const explicitReviewRequired = metadata.review_required === true;
  const hasAnyReviewFields =
    typeof metadata.change_under_review === "string" ||
    typeof metadata.intended_business_outcome === "string" ||
    typeof metadata.primary_metric === "string" ||
    typeof metadata.expected_direction === "string" ||
    typeof metadata.minimum_meaningful_delta === "number";
  const heuristicConsequential = looksConsequentialByHeuristic(job, context);
  const reviewRequired = explicitReviewRequired || hasAnyReviewFields || heuristicConsequential;
  const missingFields: string[] = [];
  let invalidReason: string | null = null;

  const sourceType =
    metadata.source_type === "run" || metadata.source_type === undefined
      ? "run"
      : null;
  if (!sourceType) {
    invalidReason = `Unsupported source_type "${String(metadata.source_type)}". Chat accountability currently syncs only to kernel runs.`;
  }

  const runtimeRefHint =
    typeof metadata.runtime_ref_hint === "string" && metadata.runtime_ref_hint.trim().length > 0
      ? metadata.runtime_ref_hint
      : `supabase:al_job:${job.id}`;

  const changeUnderReview =
    typeof metadata.change_under_review === "string" && metadata.change_under_review.trim().length > 0
      ? metadata.change_under_review
      : truncate(job.task, 120) || job.job_type;
  const intendedBusinessOutcome =
    typeof metadata.intended_business_outcome === "string" &&
    metadata.intended_business_outcome.trim().length > 0
      ? metadata.intended_business_outcome
      : reviewRequired
        ? "Missing intended business outcome at dispatch."
        : "Not review-required.";
  const primaryMetric =
    typeof metadata.primary_metric === "string" && metadata.primary_metric.trim().length > 0
      ? metadata.primary_metric
      : reviewRequired
        ? "unknown"
        : "not_applicable";
  const expectedDirection =
    metadata.expected_direction === "increase" ||
    metadata.expected_direction === "decrease" ||
    metadata.expected_direction === "hold"
      ? metadata.expected_direction
      : reviewRequired
        ? "hold"
        : "hold";
  const minimumMeaningfulDelta =
    typeof metadata.minimum_meaningful_delta === "number" &&
    Number.isFinite(metadata.minimum_meaningful_delta)
      ? metadata.minimum_meaningful_delta
      : reviewRequired
        ? 0
        : 0;

  if (reviewRequired) {
    if (!businessId) missingFields.push("business_id");
    if (!owner) missingFields.push("owner");
    if (
      !(typeof metadata.change_under_review === "string" && metadata.change_under_review.trim().length > 0)
    ) {
      missingFields.push("change_under_review");
    }
    if (
      !(
        typeof metadata.intended_business_outcome === "string" &&
        metadata.intended_business_outcome.trim().length > 0
      )
    ) {
      missingFields.push("intended_business_outcome");
    }
    if (!(typeof metadata.primary_metric === "string" && metadata.primary_metric.trim().length > 0)) {
      missingFields.push("primary_metric");
    }
    if (
      metadata.expected_direction !== "increase" &&
      metadata.expected_direction !== "decrease" &&
      metadata.expected_direction !== "hold"
    ) {
      missingFields.push("expected_direction");
    }
    if (
      typeof metadata.minimum_meaningful_delta !== "number" ||
      !Number.isFinite(metadata.minimum_meaningful_delta)
    ) {
      missingFields.push("minimum_meaningful_delta");
    }
    if (!runtimeRefHint) {
      missingFields.push("runtime_ref_hint");
    }
  }

  const metadataComplete = reviewRequired && !invalidReason && missingFields.length === 0;
  let incompleteReason: string | null = null;

  if (invalidReason) {
    incompleteReason = invalidReason;
  } else if (reviewRequired && missingFields.length > 0) {
    incompleteReason = explicitReviewRequired
      ? `Dispatch contract is invalid. Missing required fields: ${missingFields.join(", ")}.`
      : `Action appears consequential but dispatch metadata is missing required fields: ${missingFields.join(", ")}.`;
  }

  return {
    sourceTool,
    sourceType: "run",
    businessId,
    owner,
    reviewRequired,
    runtimeRefHint,
    metadataComplete,
    missingFields,
    invalidReason,
    incompleteReason,
    changeUnderReview,
    intendedBusinessOutcome,
    primaryMetric,
    expectedDirection,
    minimumMeaningfulDelta,
    comparisonWindow:
      typeof metadata.comparison_window === "string" ? metadata.comparison_window : null,
    riskTrustComplianceNotes:
      typeof metadata.risk_trust_compliance_notes === "string"
        ? metadata.risk_trust_compliance_notes
        : null,
  };
}

function lineageForJob(job: RemoteAlJob, classification: SyncClassification | null): RemoteJobLineage {
  if (job.ceo_id && KNOWN_LEGACY_CEO_IDS.has(job.ceo_id)) {
    return ageInMs(job.created_at) > LEGACY_IGNORE_MS ? "legacy-ignored" : "legacy-known";
  }

  if (!classification) {
    return "current-unsupported";
  }

  return "current-supported";
}

function errorJobIds(syncSummary?: ChatActionSyncSummary): Set<number> {
  const ids = new Set<number>();
  for (const error of syncSummary?.errors || []) {
    const match = error.match(/al_job\s+(\d+)/i);
    if (!match) {
      continue;
    }

    ids.add(Number(match[1]));
  }

  return ids;
}

function buildRemoteJobHealthRecord(input: {
  job: RemoteAlJob;
  classification: SyncClassification | null;
  runExists: boolean;
  debt: ReviewDebtRecord | undefined;
  syncErrored: boolean;
}): RemoteJobHealthRecord {
  const { job, classification, runExists, debt, syncErrored } = input;
  const lineage = lineageForJob(job, classification);
  const flags: RemoteJobFlag[] = [];
  const openJob = job.status === "pending" || job.status === "running";
  const age = ageInMs(job.created_at);

  if (syncErrored) {
    flags.push("failed-sync");
  }

  if (!runExists && (job.status === "done" || job.status === "error")) {
    flags.push("orphaned");
  }

  if (openJob && age > STALE_OPEN_JOB_MS) {
    flags.push("stale-open");
  }

  if (
    lineage === "current-supported" &&
    classification?.sourceTool === "delegate_to_ceo" &&
    openJob &&
    age > STALE_OPEN_JOB_MS
  ) {
    flags.push("manual-confirmation-needed");
  }

  if (
    lineage === "current-supported" &&
    classification?.reviewRequired &&
    !classification.metadataComplete
  ) {
    flags.push("missing-consequential-metadata");
  }

  if (lineage === "current-supported" && debt && !debt.metadata_complete) {
    flags.push("incomplete-review-data");
  }

  return {
    externalRef: `supabase:al_job:${job.id}`,
    jobType: job.job_type,
    ceoId: job.ceo_id,
    businessId: classification?.businessId ?? null,
    status: job.status,
    createdAt: job.created_at,
    lineage,
    flags,
    ageBucket: ageBucketFor(job.created_at),
  };
}

function buildRunNotes(
  job: RemoteAlJob,
  context: ParsedJobContext,
  classification: SyncClassification,
): string {
  const lines = [
    `Remote chat job ${job.id}`,
    `Type: ${job.job_type}`,
    `Source tool: ${classification.sourceTool}`,
    `Task: ${truncate(job.task, 500)}`,
  ];

  if (classification.reviewRequired) {
    lines.push(`Review required: yes`);
    lines.push(`Runtime ref hint: ${classification.runtimeRefHint}`);
    lines.push(`Change under review: ${classification.changeUnderReview}`);
    lines.push(`Intended outcome: ${classification.intendedBusinessOutcome}`);
    lines.push(
      `Metric: ${classification.primaryMetric} | direction: ${classification.expectedDirection} | minimum delta: ${classification.minimumMeaningfulDelta}`,
    );
    lines.push(`Owner: ${classification.owner}`);
    if (classification.comparisonWindow) {
      lines.push(`Comparison window: ${classification.comparisonWindow}`);
    }
    if (classification.riskTrustComplianceNotes) {
      lines.push(`Risk/trust/compliance: ${classification.riskTrustComplianceNotes}`);
    }
    if (!classification.metadataComplete && classification.incompleteReason) {
      lines.push(`Review metadata gap: ${classification.incompleteReason}`);
    }
  } else {
    lines.push(`Review required: no`);
  }

  const domain = typeof context.domain === "string" ? context.domain : null;
  const repo = typeof context.repo === "string" ? context.repo : null;
  const model = typeof context.model === "string" ? context.model : null;
  const taskClass = typeof context.task_class === "string" ? context.task_class : null;
  const summary = typeof context.summary === "string" ? context.summary : null;
  const preferredExecutionPath =
    typeof context.preferred_execution_path === "string"
      ? context.preferred_execution_path
      : null;
  const selectedExecutionPath =
    typeof context.selected_execution_path === "string"
      ? context.selected_execution_path
      : null;
  const fallbackExecutionPath =
    typeof context.fallback_execution_path === "string"
      ? context.fallback_execution_path
      : null;
  const executionStatus =
    typeof context.execution_status === "string" ? context.execution_status : null;
  const bridgeConnected =
    typeof context.bridge_connected === "boolean" ? context.bridge_connected : null;
  const reviewCheckpointRequired =
    typeof context.review_checkpoint_required === "boolean"
      ? context.review_checkpoint_required
      : null;
  const missingAccess = Array.isArray(context.missing_access)
    ? context.missing_access.join(", ")
    : typeof context.missing_access === "string"
      ? context.missing_access
      : null;
  if (job.ceo_name) lines.push(`Actor: ${job.ceo_name}`);
  if (taskClass) lines.push(`Task class: ${taskClass}`);
  if (summary) lines.push(`Summary: ${summary}`);
  if (domain) lines.push(`Domain: ${domain}`);
  if (repo) lines.push(`Repo: ${repo}`);
  if (model) lines.push(`Model: ${model}`);
  if (preferredExecutionPath) lines.push(`Preferred path: ${preferredExecutionPath}`);
  if (selectedExecutionPath) lines.push(`Selected path: ${selectedExecutionPath}`);
  if (fallbackExecutionPath) lines.push(`Fallback path: ${fallbackExecutionPath}`);
  if (executionStatus) lines.push(`Execution status: ${executionStatus}`);
  if (bridgeConnected !== null) lines.push(`Bridge connected: ${bridgeConnected ? "yes" : "no"}`);
  if (reviewCheckpointRequired !== null) {
    lines.push(`Review checkpoint required: ${reviewCheckpointRequired ? "yes" : "no"}`);
  }
  if (missingAccess) lines.push(`Missing access: ${missingAccess}`);
  if (job.result) lines.push(`Result: ${truncate(job.result, 600)}`);
  if (job.error_msg) lines.push(`Error: ${truncate(job.error_msg, 600)}`);

  return lines.join("\n");
}

interface HostedBrowserObservation {
  jobId: number;
  externalRef: string;
  createdAt: string;
  status: RemoteJobStatus;
  executionStatus: string | null;
  hostedBrowserStatus: string | null;
  hostedExecutionError: string | null;
}

function isHostedExecutionPath(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(HOSTED_BROWSER_EXECUTION_PATH);
}

function isHostedObservationSuccess(observation: HostedBrowserObservation): boolean {
  if (observation.status !== "done") {
    return false;
  }

  if (
    observation.executionStatus === "done" ||
    observation.executionStatus === "completed" ||
    observation.executionStatus === "cart_ready_for_review"
  ) {
    return true;
  }

  return observation.executionStatus === null;
}

async function fetchRemoteJobs(config: RuntimeConfig): Promise<RemoteJobFetchResult> {
  let envText: string;
  try {
    envText = await fs.readFile(config.localEnvPath, "utf8");
  } catch {
    return {
      jobs: [],
      warning: `Local secret authority missing at ${config.localEnvPath}. Live chat actions cannot be mirrored into the kernel.`,
    };
  }

  const { supabaseUrl, supabaseKey } = parseSecrets(envText);
  if (!supabaseUrl || !supabaseKey) {
    return {
      jobs: [],
      warning:
        "Local secret authority is missing SUPABASE_URL or SUPABASE_KEY. Live chat actions cannot be mirrored into the kernel.",
    };
  }

  const url = new URL("/rest/v1/al_jobs", supabaseUrl);
  url.searchParams.set(
    "select",
    "id,job_type,ceo_id,ceo_name,task,context,status,result,error_msg,created_at,started_at,completed_at,triggered_by",
  );
  url.searchParams.set("triggered_by", "eq.al_chat");
  url.searchParams.set("order", "created_at.desc");
  url.searchParams.set("limit", "200");

  const response = await fetch(url, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return {
      jobs: [],
      warning: `Live chat sync failed (${response.status}). ${truncate(detail, 200)}`,
    };
  }

  return {
    jobs: (await response.json()) as RemoteAlJob[],
    warning: null,
  };
}

async function patchRemoteJobContext(
  config: RuntimeConfig,
  jobId: number,
  context: ParsedJobContext,
): Promise<void> {
  const envText = await fs.readFile(config.localEnvPath, "utf8");
  const { supabaseUrl, supabaseKey } = parseSecrets(envText);
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_KEY in local secret authority.");
  }

  const url = new URL("/rest/v1/al_jobs", supabaseUrl);
  url.searchParams.set("id", `eq.${jobId}`);

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      context: JSON.stringify(context),
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Failed to patch al_job ${jobId}: ${truncate(detail, 200)}`);
  }
}

export async function verifyDelegationBoundaryEvidence(
  db: Database,
  config: RuntimeConfig,
  input: {
    refreshSource?: boolean;
  } = {},
): Promise<VerifyDelegationBoundaryResult> {
  const checkedAt = new Date().toISOString();
  const refreshSource = input.refreshSource === true;
  const noteMessages: string[] = [];
  let projectRef =
    typeof process.env.SUPABASE_PROJECT_REF === "string"
      ? process.env.SUPABASE_PROJECT_REF.trim()
      : "";

  try {
    const linkedProjectRef = (await fs.readFile(config.delegationProjectRefPath, "utf8")).trim();
    if (linkedProjectRef) {
      projectRef = linkedProjectRef;
    }
  } catch {
    if (!projectRef) {
      throw new Error(
        `Missing linked project ref at ${config.delegationProjectRefPath}. Run the Sentinel Supabase link flow first.`,
      );
    }
  }

  const functionsPayload = await runSupabaseJsonCommand(config, [
    "functions",
    "list",
    "--project-ref",
    projectRef,
    "-o",
    "json",
  ]);
  const remoteFunction = extractRemoteFunctionMetadata(
    functionsPayload,
    config.delegationFunctionSlug,
  );

  if (refreshSource) {
    await runSupabaseCommand(config, [
      "functions",
      "download",
      config.delegationFunctionSlug,
      "--project-ref",
      projectRef,
    ]);
  }

  const [sourceEvidence, contractNoteEvidence] = await Promise.all([
    readFileEvidence(config.delegationFunctionSourcePath),
    readFileEvidence(config.delegationContractNotePath),
  ]);

  const localSourceFresh =
    sourceEvidence.present &&
    (!remoteFunction?.updatedAt || !isOlderThan(sourceEvidence.mtime, remoteFunction.updatedAt));
  const newestEvidenceTimestamp = remoteFunction?.updatedAt || sourceEvidence.mtime;
  const contractNoteCurrent =
    contractNoteEvidence.present &&
    (!newestEvidenceTimestamp ||
      !isOlderThan(contractNoteEvidence.mtime, newestEvidenceTimestamp));
  const driftSuspected =
    !remoteFunction ||
    remoteFunction.status !== "ACTIVE" ||
    remoteFunction.verifyJwt !== false ||
    !sourceEvidence.present ||
    !localSourceFresh ||
    !contractNoteEvidence.present ||
    !contractNoteCurrent;

  if (!remoteFunction) {
    noteMessages.push("Remote function not found in live function metadata.");
  } else {
    noteMessages.push(
      `Remote status ${remoteFunction.status}, version ${
        remoteFunction.version ?? "unknown"
      }, verify_jwt ${
        remoteFunction.verifyJwt === null ? "unknown" : String(remoteFunction.verifyJwt)
      }.`,
    );
  }
  if (!sourceEvidence.present) {
    noteMessages.push("Downloaded local source is missing.");
  } else if (!localSourceFresh) {
    noteMessages.push("Downloaded local source is older than the deployed function updated_at timestamp.");
  }
  if (!contractNoteEvidence.present) {
    noteMessages.push("Contract note is missing.");
  } else if (!contractNoteCurrent) {
    noteMessages.push("Contract note is older than the latest downloaded source or deployed update.");
  }
  if (refreshSource) {
    noteMessages.push("Deployed source was refreshed during this check.");
  }

  const check = recordDelegationBoundaryCheck(db, {
    checked_at: checkedAt,
    project_ref: projectRef,
    function_slug: config.delegationFunctionSlug,
    function_status: remoteFunction?.status || "MISSING",
    function_version: remoteFunction?.version ?? null,
    verify_jwt: remoteFunction?.verifyJwt ?? null,
    remote_updated_at: remoteFunction?.updatedAt ?? null,
    local_source_path: config.delegationFunctionSourcePath,
    local_source_present: sourceEvidence.present,
    local_source_sha256: sourceEvidence.sha256,
    local_source_mtime: sourceEvidence.mtime,
    local_source_fresh: localSourceFresh,
    contract_note_path: config.delegationContractNotePath,
    contract_note_present: contractNoteEvidence.present,
    contract_note_sha256: contractNoteEvidence.sha256,
    contract_note_mtime: contractNoteEvidence.mtime,
    contract_note_current: contractNoteCurrent,
    refreshed_source: refreshSource,
    drift_suspected: driftSuspected,
    notes: noteMessages.join(" "),
  });

  return {
    check,
    contractStatus: boundaryContractStatusForCheck(
      check,
      config.delegationEvidenceStalenessDays,
    ),
  };
}

export async function confirmDelegationBoundary(
  db: Database,
  config: RuntimeConfig,
  input: ConfirmDelegationBoundaryInput,
): Promise<ConfirmDelegationBoundaryResult> {
  const jobId = parseJobReference(input);
  const result = await fetchRemoteJobs(config);
  if (result.warning) {
    throw new Error(result.warning);
  }

  const job = result.jobs.find((item) => item.id === jobId);
  if (!job) {
    throw new Error(`al_job ${jobId} not found.`);
  }
  if (job.job_type !== "delegate_to_ceo") {
    throw new Error(`al_job ${jobId} is not a delegation job.`);
  }

  const context = parseContext(job.context);
  const classification = classifyJob(job, context);
  const lineage = lineageForJob(job, classification);
  const confirmation = recordDelegationConfirmation(db, {
    external_ref: `supabase:al_job:${job.id}`,
    job_id: job.id,
    ceo_id: job.ceo_id,
    remote_status: job.status,
    lineage,
    confirmation_status: input.status,
    actor: input.actor,
    note: input.note,
  });
  const syncSummary = await syncChatActionsToKernel(db, config);

  return {
    confirmation,
    syncSummary,
  };
}

export async function syncChatActionsToKernel(
  db: Database,
  config: RuntimeConfig,
): Promise<ChatActionSyncSummary> {
  const result = await fetchRemoteJobs(config);

  if (result.warning) {
    return {
      attempted: false,
      warning: result.warning,
      fetched: 0,
      createdRuns: 0,
      updatedRuns: 0,
      syncedCompleteReviewDebt: 0,
      syncedIncompleteReviewDebt: 0,
      jobsSkippedDueMissingConsequentialMetadata: 0,
      jobsFailedInvalidDispatchContract: 0,
      skipped: 0,
      errors: [],
    };
  }

  const summary: ChatActionSyncSummary = {
    attempted: true,
    warning: null,
    fetched: result.jobs.length,
    createdRuns: 0,
    updatedRuns: 0,
    syncedCompleteReviewDebt: 0,
    syncedIncompleteReviewDebt: 0,
    jobsSkippedDueMissingConsequentialMetadata: 0,
    jobsFailedInvalidDispatchContract: 0,
    skipped: 0,
    errors: [],
  };
  let sawCurrentSupportedDispatchSignal = false;
  let latestHostedBrowserObservation: HostedBrowserObservation | null = null;

  for (const job of result.jobs) {
    const context = parseContext(job.context);
    const classification = classifyJob(job, context);
    const lineage = lineageForJob(job, classification);
    if (!classification) {
      summary.skipped += 1;
      continue;
    }

    if (lineage === "current-supported") {
      sawCurrentSupportedDispatchSignal = true;
    }

    const selectedExecutionPath =
      typeof context.selected_execution_path === "string"
        ? context.selected_execution_path
        : null;
    if (
      classification.sourceTool === "browser_commerce_design" &&
      isHostedExecutionPath(selectedExecutionPath) &&
      (latestHostedBrowserObservation === null ||
        new Date(job.created_at).getTime() >
          new Date(latestHostedBrowserObservation.createdAt).getTime())
    ) {
      latestHostedBrowserObservation = {
        jobId: job.id,
        externalRef: `supabase:al_job:${job.id}`,
        createdAt: job.created_at,
        status: job.status,
        executionStatus:
          typeof context.execution_status === "string"
            ? context.execution_status
            : null,
        hostedBrowserStatus:
          typeof context.hosted_browser_status === "string"
            ? context.hosted_browser_status
            : null,
        hostedExecutionError:
          typeof context.hosted_execution_error === "string"
            ? context.hosted_execution_error
            : null,
      };
    }

    if (job.job_type === "delegate_to_ceo" && !classification.businessId && !classification.reviewRequired) {
      summary.skipped += 1;
      continue;
    }

    const externalRef = `supabase:al_job:${job.id}`;
    const runStatus = normalizeRunStatus(job.status);
    const notes = buildRunNotes(job, context, classification);
    const existing = getRunByExternalRef(db, externalRef);

    try {
      const record =
        existing ||
        createRun(db, {
          runType: runTypeFromSourceTool(classification.sourceTool),
          businessId: classification.businessId,
          status: runStatus,
          externalRef,
          notes,
          startedAt: job.started_at || job.created_at,
          completedAt: job.completed_at,
          reviewRequired: classification.reviewRequired,
        });

      if (existing) {
        updateRun(db, {
          id: existing.id,
          status: runStatus,
          notes,
          reviewRequired: classification.reviewRequired,
          completedAt: job.completed_at,
        });
        summary.updatedRuns += 1;
      } else {
        summary.createdRuns += 1;
      }

      if (classification.reviewRequired) {
        if (classification.invalidReason) {
          summary.jobsFailedInvalidDispatchContract += 1;
        } else if (!classification.metadataComplete) {
          summary.jobsSkippedDueMissingConsequentialMetadata += 1;
        }

        upsertReviewDebt(db, {
          linkedRuntimeRef: `kernel:run:${record.id}`,
          sourceType: "run",
          sourceTool: classification.sourceTool,
          sourceId: record.id,
          businessId: classification.businessId,
          owner: classification.owner,
          changeUnderReview: classification.changeUnderReview,
          intendedBusinessOutcome: classification.intendedBusinessOutcome,
          primaryMetric: classification.primaryMetric,
          expectedDirection: classification.expectedDirection,
          minimumMeaningfulDelta: classification.minimumMeaningfulDelta,
          comparisonWindow: classification.comparisonWindow,
          riskTrustComplianceNotes: classification.riskTrustComplianceNotes,
          status:
            runStatus === "completed" || runStatus === "cancelled"
              ? "ready_for_review"
              : "pending_review",
          metadataComplete: classification.metadataComplete,
          incompleteReason: classification.incompleteReason,
          backfilled: false,
          createdAt: job.created_at,
          readyAt:
            runStatus === "completed" || runStatus === "cancelled"
              ? job.completed_at || job.created_at
              : null,
        });

        if (classification.metadataComplete) {
          summary.syncedCompleteReviewDebt += 1;
        } else {
          summary.syncedIncompleteReviewDebt += 1;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown sync error.";
      summary.errors.push(`al_job ${job.id}: ${message}`);
    }
  }

  touchToolVerification(db, {
    toolIds: sawCurrentSupportedDispatchSignal
      ? ["supabase-bridge", "al-chat-ui"]
      : ["supabase-bridge"],
    source: "inferred",
    actor: "chat-sync",
  });
  if (sawCurrentSupportedDispatchSignal) {
    touchLaneVerification(db, {
      laneIds: ["board-feed-executive-office"],
      source: "inferred",
      actor: "chat-sync",
    });
  }

  if (latestHostedBrowserObservation) {
    if (isHostedObservationSuccess(latestHostedBrowserObservation)) {
      const note =
        `Hosted Browserbase + Stagehand execution verified by ${latestHostedBrowserObservation.externalRef} ` +
        `at ${latestHostedBrowserObservation.createdAt}.`;
      for (const toolId of HOSTED_BROWSER_TOOL_IDS) {
        setToolRuntimeState(db, {
          toolId,
          status: "connected",
          notes: note,
          source: "inferred",
          actor: "chat-sync",
        });
      }
      touchLaneVerification(db, {
        laneIds: ["wrenchready-branding-commerce"],
        source: "inferred",
        actor: "chat-sync-hosted-browser",
      });
    } else {
      const reason =
        latestHostedBrowserObservation.hostedExecutionError ||
        latestHostedBrowserObservation.executionStatus ||
        latestHostedBrowserObservation.hostedBrowserStatus ||
        latestHostedBrowserObservation.status;
      setToolRuntimeState(db, {
        toolId: "browserbase-hosted-browser",
        status: "planned",
        notes:
          `Hosted browser verification is not currently passing (latest: ${latestHostedBrowserObservation.externalRef}). ` +
          `Reason: ${reason}.`,
        source: "inferred",
        actor: "chat-sync-hosted-browser",
      });
      setToolRuntimeState(db, {
        toolId: "stagehand-browser-runtime",
        status: "planned",
        notes:
          `Stagehand runtime is degraded in hosted execution (latest: ${latestHostedBrowserObservation.externalRef}). ` +
          `Reason: ${reason}.`,
        source: "inferred",
        actor: "chat-sync-hosted-browser",
      });
    }

    refreshLaneAccessContracts(db);
  }

  return summary;
}

export async function inspectChatSyncHealth(
  db: Database,
  config: RuntimeConfig,
  syncSummary?: ChatActionSyncSummary,
): Promise<ChatSyncHealth> {
  const result = await fetchRemoteJobs(config);

  if (result.warning) {
    return {
      attempted: false,
      warning: result.warning,
      currentSupportedJobs: 0,
      currentUnsupportedJobs: 0,
      legacyKnownJobs: 0,
      legacyIgnoredJobs: 0,
      liveUnsyncedJobs: 0,
      staleOpenJobs: 0,
      manualConfirmationNeededJobs: 0,
      missingConsequentialMetadata: 0,
      syncedIncompleteReviewData: 0,
      failedSyncAttempts: syncSummary?.errors.length ?? 0,
      orphanedAccountabilityRows: 0,
      lineageBreakdown: [],
      ageBreakdown: [],
      oldestByFlag: [],
      liveRiskExamples: [],
      legacyResidueExamples: [],
      nextActions: [],
      oldestOpenRemoteJob: null,
    };
  }

  const debtsByRuntimeRef = new Map<string, ReviewDebtRecord>(
    listReviewDebts(db).map((debt) => [debt.linked_runtime_ref, debt]),
  );
  const latestConfirmations = getLatestDelegationConfirmations(db);
  const syncErrorIds = errorJobIds(syncSummary);
  const lineageCounts = new Map<RemoteJobLineage, number>();
  const ageCounts = new Map<RemoteJobAgeBucket, number>();
  const healthRecords: RemoteJobHealthRecord[] = [];
  let currentSupportedJobs = 0;
  let currentUnsupportedJobs = 0;
  let legacyKnownJobs = 0;
  let legacyIgnoredJobs = 0;
  let liveUnsyncedJobs = 0;
  let staleOpenJobs = 0;
  let manualConfirmationNeededJobs = 0;
  let missingConsequentialMetadata = 0;
  let syncedIncompleteReviewData = 0;
  let orphanedAccountabilityRows = 0;
  const liveRiskExamples: string[] = [];
  const legacyResidueExamples: string[] = [];

  const openRemoteJobs = result.jobs
    .filter((job) => job.status === "pending" || job.status === "running")
    .sort((left, right) => left.created_at.localeCompare(right.created_at));
  const oldestOpen = openRemoteJobs[0];

  for (const job of result.jobs) {
    const context = parseContext(job.context);
    const classification = classifyJob(job, context);
    const externalRef = `supabase:al_job:${job.id}`;
    const run = getRunByExternalRef(db, externalRef);
    const debt = run ? debtsByRuntimeRef.get(`kernel:run:${run.id}`) : undefined;
    const record = buildRemoteJobHealthRecord({
      job,
      classification,
      runExists: Boolean(run),
      debt,
      syncErrored: syncErrorIds.has(job.id),
    });
    const latestConfirmation = latestConfirmations.get(record.externalRef);
    if (latestConfirmation) {
      record.flags = record.flags.filter((flag) => flag !== "manual-confirmation-needed");
    }

    healthRecords.push(record);
    lineageCounts.set(record.lineage, (lineageCounts.get(record.lineage) || 0) + 1);
    ageCounts.set(record.ageBucket, (ageCounts.get(record.ageBucket) || 0) + 1);

    switch (record.lineage) {
      case "current-supported":
        currentSupportedJobs += 1;
        break;
      case "current-unsupported":
        currentUnsupportedJobs += 1;
        break;
      case "legacy-known":
        legacyKnownJobs += 1;
        break;
      case "legacy-ignored":
        legacyIgnoredJobs += 1;
        break;
    }

    if (record.lineage === "current-supported" && !run && ageInMs(record.createdAt) > UNSYNCED_JOB_ACTION_MS) {
      liveUnsyncedJobs += 1;
      if (liveRiskExamples.length < 5) {
        liveRiskExamples.push(`${record.externalRef} | unsynced | ${record.jobType} | ${record.status}`);
      }
    }

    if (record.flags.includes("stale-open")) {
      staleOpenJobs += 1;
    }

    if (record.flags.includes("manual-confirmation-needed")) {
      manualConfirmationNeededJobs += 1;
    }

    if (record.flags.includes("missing-consequential-metadata")) {
      missingConsequentialMetadata += 1;
    }

    if (record.flags.includes("incomplete-review-data")) {
      syncedIncompleteReviewData += 1;
    }

    if (record.flags.includes("orphaned")) {
      orphanedAccountabilityRows += 1;
    }

    if (
      (record.lineage === "legacy-known" || record.lineage === "legacy-ignored") &&
      legacyResidueExamples.length < 5
    ) {
      legacyResidueExamples.push(
        `${record.externalRef} | ${record.ceoId ?? "unknown"} | ${record.status} | ${record.lineage}`,
      );
    }

    if (
      record.lineage === "current-supported" &&
      record.flags.length > 0 &&
      liveRiskExamples.length < 5 &&
      !liveRiskExamples.some((example) => example.startsWith(record.externalRef))
    ) {
      const confirmationSuffix = latestConfirmation
        ? ` | ${latestConfirmation.confirmation_status}`
        : "";
      liveRiskExamples.push(
        `${record.externalRef} | ${record.flags.join(", ")}${confirmationSuffix} | ${record.jobType} | ${record.status}`,
      );
    }
  }

  const oldestByFlag: Array<{
    flag: RemoteJobFlag;
    externalRef: string;
    status: RemoteJobStatus;
    createdAt: string;
  }> = [];
  for (const flag of [
    "manual-confirmation-needed",
    "stale-open",
    "failed-sync",
    "orphaned",
    "missing-consequential-metadata",
    "incomplete-review-data",
  ] as const) {
    const oldest = healthRecords
      .filter((record) => record.flags.includes(flag))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (oldest) {
      oldestByFlag.push({
        flag,
        externalRef: oldest.externalRef,
        status: oldest.status,
        createdAt: oldest.createdAt,
      });
    }
  }

  const nextActions: string[] = [];
  if (liveUnsyncedJobs > 0) {
    nextActions.push(`Act now: reconcile ${liveUnsyncedJobs} current supported chat job(s) missing kernel runs.`);
  }
  if (missingConsequentialMetadata > 0) {
    nextActions.push(
      `Act now: repair ${missingConsequentialMetadata} consequential dispatch(es) with missing metadata before outcome review decays.`,
    );
  }
  if (manualConfirmationNeededJobs > 0) {
    nextActions.push(
      `Act now: manually confirm ${manualConfirmationNeededJobs} stale delegation job(s) still open across the remote boundary.`,
    );
  }
  if ((syncSummary?.errors.length ?? 0) > 0) {
    nextActions.push(`Act now: retry sync failures on ${syncSummary?.errors.length ?? 0} job(s).`);
  }
  if (staleOpenJobs > 0 && manualConfirmationNeededJobs === 0) {
    nextActions.push(`Observe closely: ${staleOpenJobs} current open job(s) are past bridge SLA.`);
  }
  return {
    attempted: true,
    warning: null,
    currentSupportedJobs,
    currentUnsupportedJobs,
    legacyKnownJobs,
    legacyIgnoredJobs,
    liveUnsyncedJobs,
    staleOpenJobs,
    manualConfirmationNeededJobs,
    missingConsequentialMetadata,
    syncedIncompleteReviewData,
    failedSyncAttempts: syncSummary?.errors.length ?? 0,
    orphanedAccountabilityRows,
    lineageBreakdown: (
      ["current-supported", "current-unsupported", "legacy-known", "legacy-ignored"] as const
    )
      .map((lineage) => ({ lineage, count: lineageCounts.get(lineage) || 0 }))
      .filter((item) => item.count > 0),
    ageBreakdown: (["0-15m", "16-60m", "1-24h", "24h+"] as const)
      .map((bucket) => ({ bucket, count: ageCounts.get(bucket) || 0 }))
      .filter((item) => item.count > 0),
    oldestByFlag,
    liveRiskExamples,
    legacyResidueExamples,
    nextActions,
    oldestOpenRemoteJob: oldestOpen
      ? {
          externalRef: `supabase:al_job:${oldestOpen.id}`,
          jobType: oldestOpen.job_type,
          status: oldestOpen.status,
          createdAt: oldestOpen.created_at,
        }
      : null,
  };
}

export async function inspectDelegationBoundaryHealth(
  db: Database,
  config: RuntimeConfig,
  syncSummary?: ChatActionSyncSummary,
): Promise<DelegationBoundaryHealth> {
  const result = await fetchRemoteJobs(config);

  if (result.warning) {
    return {
      attempted: false,
      warning: result.warning,
      contractStatus: "unknown",
      lastVerifiedAt: null,
      remoteFunctionStatus: null,
      remoteFunctionVersion: null,
      remoteVerifyJwt: null,
      remoteUpdatedAt: null,
      localSourceFresh: false,
      contractNoteCurrent: false,
      driftSuspected: false,
      currentCanonicalJobs: 0,
      canonicalWaitingWithinSlaJobs: 0,
      canonicalNeedsConfirmationJobs: 0,
      canonicalConfirmedWaitingJobs: 0,
      canonicalConfirmedGoodJobs: 0,
      canonicalConfirmedFailedJobs: 0,
      legacyResidueJobs: 0,
      syncMismatchJobs: 0,
      deprecatedIdUsageSeenJobs: 0,
      activeCanonicalIds: [...ACTIVE_CANONICAL_REMOTE_IDS],
      legacySupportedIds: [...LEGACY_SUPPORTED_REMOTE_IDS],
      deprecatedLocallyIds: [...LEGACY_SUPPORTED_REMOTE_IDS],
      nextActions: [],
      items: [],
    };
  }

  const latestCheck = getLatestDelegationBoundaryCheck(db, config.delegationFunctionSlug);
  const latestConfirmations = getLatestDelegationConfirmations(db);
  const syncErrorIds = errorJobIds(syncSummary);
  const items: DelegationBoundaryHealthItem[] = [];
  let currentCanonicalJobs = 0;
  let canonicalWaitingWithinSlaJobs = 0;
  let canonicalNeedsConfirmationJobs = 0;
  let canonicalConfirmedWaitingJobs = 0;
  let canonicalConfirmedGoodJobs = 0;
  let canonicalConfirmedFailedJobs = 0;
  let legacyResidueJobs = 0;
  let syncMismatchJobs = 0;
  let deprecatedIdUsageSeenJobs = 0;

  for (const job of result.jobs) {
    if (job.job_type !== "delegate_to_ceo") {
      continue;
    }

    const context = parseContext(job.context);
    const classification = classifyJob(job, context);
    const run = getRunByExternalRef(db, `supabase:al_job:${job.id}`);
    const record = buildRemoteJobHealthRecord({
      job,
      classification,
      runExists: Boolean(run),
      debt: undefined,
      syncErrored: syncErrorIds.has(job.id),
    });

    const latestConfirmation = latestConfirmations.get(record.externalRef) || null;
    const idClassification: DelegationBoundaryHealthItem["idClassification"] =
      record.ceoId && ACTIVE_CANONICAL_REMOTE_IDS.includes(record.ceoId as (typeof ACTIVE_CANONICAL_REMOTE_IDS)[number])
        ? "active-canonical"
        : record.ceoId && LEGACY_SUPPORTED_REMOTE_IDS.includes(record.ceoId as (typeof LEGACY_SUPPORTED_REMOTE_IDS)[number])
          ? "deprecated-locally"
          : "legacy-supported";
    let action: DelegationBoundaryHealthItem["action"] = "safe_to_wait";
    let note = "Remote delegation is within SLA. Safe to wait.";

    if (record.lineage === "legacy-known" || record.lineage === "legacy-ignored") {
      action = "legacy_only";
      note = "Legacy old-org delegation residue. Keep visible for history, not current execution risk.";
      legacyResidueJobs += 1;
      if (record.ceoId && LEGACY_SUPPORTED_REMOTE_IDS.includes(record.ceoId as (typeof LEGACY_SUPPORTED_REMOTE_IDS)[number])) {
        deprecatedIdUsageSeenJobs += 1;
      }
    } else {
      currentCanonicalJobs += 1;
      if (!run && (job.status === "done" || job.status === "error" || ageInMs(job.created_at) > UNSYNCED_JOB_ACTION_MS)) {
        action = "sync_needed";
        note = "Current canonical delegation is missing a matched kernel run or missed the sync SLA.";
        syncMismatchJobs += 1;
      } else if (record.flags.includes("manual-confirmation-needed")) {
        if (latestConfirmation?.confirmation_status === "confirmed_waiting") {
          action = "confirmed_waiting";
          note = `Waiting acknowledged by ${latestConfirmation.actor} on ${latestConfirmation.created_at}. ${latestConfirmation.note}`;
          canonicalConfirmedWaitingJobs += 1;
        } else if (latestConfirmation?.confirmation_status === "confirmed_good") {
          action = "confirmed_good";
          note = `Completion or acceptability confirmed by ${latestConfirmation.actor} on ${latestConfirmation.created_at}. ${latestConfirmation.note}`;
          canonicalConfirmedGoodJobs += 1;
        } else if (latestConfirmation?.confirmation_status === "confirmed_failed") {
          action = "confirmed_failed";
          note = `Failure or escalation confirmed by ${latestConfirmation.actor} on ${latestConfirmation.created_at}. ${latestConfirmation.note}`;
          canonicalConfirmedFailedJobs += 1;
        } else {
          action = "needs_confirmation";
          note = "Current canonical delegation is stale across the remote boundary and needs manual confirmation.";
          canonicalNeedsConfirmationJobs += 1;
        }
      } else {
        canonicalWaitingWithinSlaJobs += 1;
      }
    }

    items.push({
      externalRef: record.externalRef,
      ceoId: record.ceoId,
      lineage: record.lineage,
      status: record.status,
      ageBucket: record.ageBucket,
      idClassification,
      action,
      note,
      latestConfirmation,
    });
  }

  items.sort((left, right) => left.externalRef.localeCompare(right.externalRef));

  const nextActions: string[] = [];
  const contractStatus = boundaryContractStatusForCheck(
    latestCheck,
    config.delegationEvidenceStalenessDays,
  );
  if (contractStatus === "unknown") {
    nextActions.push(
      "Act now: run verify-delegation-boundary so the remote delegation contract stays evidence-backed.",
    );
  } else if (contractStatus === "remote-contract-drift-suspected") {
    nextActions.push(
      "Act now: remote contract drift is suspected. Run verify-delegation-boundary --refresh-source true and refresh the contract note before trusting delegation health.",
    );
  } else if (contractStatus === "evidence-stale") {
    nextActions.push(
      `Act soon: delegation evidence is older than ${config.delegationEvidenceStalenessDays} day(s). Run verify-delegation-boundary.`,
    );
  }
  if (canonicalNeedsConfirmationJobs > 0) {
    nextActions.push(
      `Act now: confirm ${canonicalNeedsConfirmationJobs} stale canonical delegation job(s) with confirm-delegation-boundary.`,
    );
  }
  if (canonicalConfirmedFailedJobs > 0) {
    nextActions.push(
      `Act now: repair or escalate ${canonicalConfirmedFailedJobs} confirmed-failed delegation job(s).`,
    );
  }
  if (syncMismatchJobs > 0) {
    nextActions.push(
      `Act now: reconcile ${syncMismatchJobs} canonical delegation job(s) missing kernel correlation.`,
    );
  }
  if (canonicalConfirmedWaitingJobs > 0) {
    nextActions.push(
      `Wait: ${canonicalConfirmedWaitingJobs} stale canonical delegation job(s) are acknowledged as still waiting.`,
    );
  }
  if (deprecatedIdUsageSeenJobs > 0) {
    nextActions.push(
      `Legacy only: deprecated remote ids still appear in ${deprecatedIdUsageSeenJobs} delegation row(s). Do not treat them as current doctrine failures.`,
    );
  }

  return {
    attempted: true,
    warning: null,
    contractStatus,
    lastVerifiedAt: latestCheck?.checked_at ?? null,
    remoteFunctionStatus: latestCheck?.function_status ?? null,
    remoteFunctionVersion: latestCheck?.function_version ?? null,
    remoteVerifyJwt: latestCheck?.verify_jwt ?? null,
    remoteUpdatedAt: latestCheck?.remote_updated_at ?? null,
    localSourceFresh: latestCheck?.local_source_fresh ?? false,
    contractNoteCurrent: latestCheck?.contract_note_current ?? false,
    driftSuspected: latestCheck?.drift_suspected ?? false,
    currentCanonicalJobs,
    canonicalWaitingWithinSlaJobs,
    canonicalNeedsConfirmationJobs,
    canonicalConfirmedWaitingJobs,
    canonicalConfirmedGoodJobs,
    canonicalConfirmedFailedJobs,
    legacyResidueJobs,
    syncMismatchJobs,
    deprecatedIdUsageSeenJobs,
    activeCanonicalIds: [...ACTIVE_CANONICAL_REMOTE_IDS],
    legacySupportedIds: [...LEGACY_SUPPORTED_REMOTE_IDS],
    deprecatedLocallyIds: [...LEGACY_SUPPORTED_REMOTE_IDS],
    nextActions,
    items,
  };
}

export async function repairChatJobDispatchMetadata(
  db: Database,
  config: RuntimeConfig,
  input: RepairChatJobInput,
): Promise<RepairChatJobResult> {
  const result = await fetchRemoteJobs(config);
  if (result.warning) {
    throw new Error(result.warning);
  }

  const job = result.jobs.find((item) => item.id === input.jobId);
  if (!job) {
    throw new Error(`al_job ${input.jobId} not found.`);
  }

  const context = parseContext(job.context);
  const sourceTool = supportedSourceTool(job);
  if (!sourceTool) {
    throw new Error(`al_job ${input.jobId} is not a supported chat accountability source.`);
  }

  const mergedMetadata: DispatchMetadata = {
    review_required: true,
    business_id: input.businessId ?? businessIdFromJob(job, context),
    owner: normalizeOwnerLabel(
      input.owner ?? defaultOwner(input.businessId ?? businessIdFromJob(job, context)),
      input.businessId ?? businessIdFromJob(job, context),
    ),
    change_under_review: input.changeUnderReview,
    intended_business_outcome: input.intendedBusinessOutcome,
    primary_metric: input.primaryMetric,
    expected_direction: input.expectedDirection,
    minimum_meaningful_delta: input.minimumMeaningfulDelta,
    source_type: "run",
    source_tool: sourceTool,
    runtime_ref_hint:
      (typeof context.dispatch_metadata?.runtime_ref_hint === "string" &&
        context.dispatch_metadata.runtime_ref_hint) ||
      `supabase:al_job:${job.id}`,
    comparison_window: input.comparisonWindow ?? undefined,
    risk_trust_compliance_notes: input.riskTrustComplianceNotes ?? undefined,
    actor: input.actor,
    lane_id: input.laneId ?? undefined,
    authority_level: input.authorityLevel ?? undefined,
    board_feed_impact: input.boardFeedImpact ?? undefined,
  };

  const nextContext: ParsedJobContext = {
    ...context,
    dispatch_metadata: {
      ...(context.dispatch_metadata || {}),
      ...mergedMetadata,
    },
    repair_history: [
      ...((context.repair_history || []).filter((item) => item && typeof item === "object")),
      {
        repaired_at: new Date().toISOString(),
        actor: input.actor,
        reason: input.reason,
        patched_fields: [
          "business_id",
          "owner",
          "change_under_review",
          "intended_business_outcome",
          "primary_metric",
          "expected_direction",
          "minimum_meaningful_delta",
          "comparison_window",
          "risk_trust_compliance_notes",
          "lane_id",
          "authority_level",
          "board_feed_impact",
        ],
      },
    ],
  };

  await patchRemoteJobContext(config, input.jobId, nextContext);
  const syncSummary = await syncChatActionsToKernel(db, config);

  return {
    jobId: input.jobId,
    externalRef: `supabase:al_job:${input.jobId}`,
    reviewRequired: true,
    syncSummary,
    repairedMetadata: nextContext.dispatch_metadata || {},
  };
}
