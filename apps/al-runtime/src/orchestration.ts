import crypto from "node:crypto";
import type { Database } from "sql.js";
import type { RuntimeConfig } from "./config.js";
import { defaultOwnerForBusiness } from "./ceoIdentity.js";
import { queryAll } from "./db.js";

export type OrchestrationLayer = "reviewer" | "ceo" | "chairman" | "verification";
export type ModelTier = "small" | "medium" | "strong" | "premium";
export type JobPriority = "low" | "normal" | "high" | "urgent";
export type OrchestrationProvider = "mock" | "openai";

export type ReviewerTaskClass =
  | "google_ads_audit"
  | "landing_page_audit"
  | "crm_pipeline_audit"
  | "dispatch_board_audit"
  | "pricing_audit"
  | "buyer_pipeline_audit";

export type TaskClass =
  | ReviewerTaskClass
  | "ceo_synthesis"
  | "chairman_synthesis"
  | "board_memo"
  | "verification_loop"
  | "post_change_audit";

export interface TaskPolicy {
  task_class: TaskClass;
  layer: OrchestrationLayer;
  model_tier: ModelTier;
  model_name: string;
  reasoning_effort: "low" | "medium" | "high";
  max_output_tokens: number;
  max_input_tokens: number;
  retry_limit: number;
  backoff_base_ms: number;
  backoff_cap_ms: number;
  concurrency: number;
  timeout_ms: number;
  allowed_tools: string[];
  downgrade_eligible: boolean;
  downgrade_model_tier: ModelTier | null;
  downgrade_model_name: string | null;
  queue_if_rate_limited: boolean;
}

export interface PromptTemplateRecord {
  id: string;
  role: string;
  template_name: string;
  version: string;
  system_prompt: string;
  output_schema_hint: string | null;
  max_output_tokens: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReviewEvidenceFinding {
  finding: string;
  confidence: number;
  risk: string;
  recommendation: string;
  evidence_refs: string[];
}

export interface ReviewerOutput {
  task_class: ReviewerTaskClass;
  lane_id: string;
  verdict: "healthy" | "degraded" | "blocked";
  findings: ReviewEvidenceFinding[];
  blockers: string[];
  recommended_actions: string[];
  confidence: number;
  summary: string;
}

export interface CeoAction {
  action: string;
  owner: string;
  authority_level:
    | "info"
    | "recommend"
    | "execute_if_safe"
    | "human_approval_required";
  linked_reviewer_lanes: string[];
}

export interface CeoOutput {
  business_id: "dominion" | "wrenchready";
  bottleneck: string;
  do_now: CeoAction[];
  blocked_by_permissions: CeoAction[];
  founder_approval_required: CeoAction[];
  needs_later_tool_access: CeoAction[];
  summary: string;
}

export interface ChairmanPriority {
  business_id: "dominion" | "wrenchready";
  item: string;
  owner: string;
  authority_level:
    | "info"
    | "recommend"
    | "execute_if_safe"
    | "human_approval_required";
  reason: string;
}

export interface ChairmanOutput {
  board_feed: ChairmanPriority[];
  approval_items: ChairmanPriority[];
  follow_up_observation_only: ChairmanPriority[];
  summary: string;
}

export interface ReviewerTaskInput {
  task_id?: string;
  business_id: "dominion" | "wrenchready";
  lane_id: string;
  task_class: ReviewerTaskClass;
  reviewer_agent: string;
  question: string;
  source_mode?: "api_control" | "review_and_recommend";
  observed: {
    findings: string[];
    evidence_refs?: string[];
    risks?: string[];
    recommendations?: string[];
    blockers?: string[];
    confidence?: number;
    notes?: string;
  };
}

export interface CeoTaskInput {
  business_id: "dominion" | "wrenchready";
  ceo_agent: string;
  question: string;
}

export interface ChairmanTaskInput {
  chairman_agent: string;
  question: string;
}

export interface LayeredRunInput {
  run_label: string;
  priority?: JobPriority;
  mode?: "api_control" | "review_and_recommend";
  reviewers: ReviewerTaskInput[];
  ceo_tasks?: CeoTaskInput[];
  chairman_task: ChairmanTaskInput;
  options?: {
    provider?: OrchestrationProvider;
    queue_non_urgent?: boolean;
    token_budget?: number;
    reviewer_concurrency_override?: number;
  };
}

export interface OrchestrationJobRecord {
  id: string;
  parent_job_id: string | null;
  run_label: string;
  layer: OrchestrationLayer;
  task_class: string;
  business_id: string | null;
  lane_id: string | null;
  agent_role: string;
  agent_id: string;
  priority: JobPriority;
  status: "queued" | "running" | "completed" | "failed";
  model_tier: ModelTier;
  model_name: string;
  reasoning_effort: string;
  max_output_tokens: number;
  allowed_tools: string[];
  timeout_ms: number;
  input_token_estimate: number;
  output_token_count: number;
  estimated_cost_usd: number;
  latency_ms: number;
  retry_count: number;
  rate_limit_error_count: number;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface OrchestrationOutputRecord {
  id: string;
  job_id: string;
  output_schema: string;
  compact_summary: string;
  output_json: Record<string, unknown>;
  created_at: string;
}

export interface LayeredRunResult {
  run_label: string;
  provider: OrchestrationProvider;
  priority: JobPriority;
  reviewer_jobs: OrchestrationJobRecord[];
  ceo_jobs: OrchestrationJobRecord[];
  chairman_job: OrchestrationJobRecord | null;
  reviewer_outputs: ReviewerOutput[];
  ceo_outputs: CeoOutput[];
  chairman_output: ChairmanOutput | null;
  metrics: {
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
    retries: number;
    rate_limit_errors: number;
    queued_jobs: number;
    failed_jobs: number;
  };
}

interface PromptSeed {
  role: string;
  template_name: string;
  version: string;
  system_prompt: string;
  output_schema_hint: string;
  max_output_tokens: number;
}

interface DispatchExecutionResult<T> {
  status: "completed" | "queued" | "failed";
  job: OrchestrationJobRecord;
  parsed_output: T | null;
}

interface ModelInvocationResult {
  output_text: string;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  retries: number;
  rate_limit_errors: number;
  model_name: string;
  model_tier: ModelTier;
}

class OrchestrationDispatchError extends Error {
  readonly code: string;
  readonly statusCode: number | null;

  constructor(code: string, message: string, statusCode: number | null = null) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

const MODEL_TIER_COST_PER_1K: Record<ModelTier, number> = {
  small: 0.0009,
  medium: 0.0035,
  strong: 0.009,
  premium: 0.028,
};

const TASK_POLICY_MATRIX: Record<TaskClass, TaskPolicy> = {
  google_ads_audit: {
    task_class: "google_ads_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["browser_snapshot", "ads_export", "landing_page_url"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  landing_page_audit: {
    task_class: "landing_page_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["browser_snapshot", "screenshot_capture"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  crm_pipeline_audit: {
    task_class: "crm_pipeline_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["crm_report_export"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  dispatch_board_audit: {
    task_class: "dispatch_board_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["dispatch_board_export", "browser_snapshot"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  pricing_audit: {
    task_class: "pricing_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["pricing_sheet", "quote_history"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  buyer_pipeline_audit: {
    task_class: "buyer_pipeline_audit",
    layer: "reviewer",
    model_tier: "small",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 420,
    max_input_tokens: 1400,
    retry_limit: 2,
    backoff_base_ms: 750,
    backoff_cap_ms: 6000,
    concurrency: 4,
    timeout_ms: 30_000,
    allowed_tools: ["buyer_pipeline_export"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  ceo_synthesis: {
    task_class: "ceo_synthesis",
    layer: "ceo",
    model_tier: "strong",
    model_name: "gpt-5.4",
    reasoning_effort: "medium",
    max_output_tokens: 700,
    max_input_tokens: 2200,
    retry_limit: 2,
    backoff_base_ms: 1200,
    backoff_cap_ms: 9000,
    concurrency: 2,
    timeout_ms: 40_000,
    allowed_tools: ["review_artifact_store"],
    downgrade_eligible: true,
    downgrade_model_tier: "medium",
    downgrade_model_name: "gpt-5.4-mini",
    queue_if_rate_limited: true,
  },
  chairman_synthesis: {
    task_class: "chairman_synthesis",
    layer: "chairman",
    model_tier: "premium",
    model_name: "gpt-5.4-thinking",
    reasoning_effort: "high",
    max_output_tokens: 760,
    max_input_tokens: 2400,
    retry_limit: 2,
    backoff_base_ms: 1500,
    backoff_cap_ms: 12_000,
    concurrency: 1,
    timeout_ms: 50_000,
    allowed_tools: ["ceo_summary_store"],
    downgrade_eligible: true,
    downgrade_model_tier: "strong",
    downgrade_model_name: "gpt-5.4",
    queue_if_rate_limited: true,
  },
  board_memo: {
    task_class: "board_memo",
    layer: "chairman",
    model_tier: "premium",
    model_name: "gpt-5.4-thinking",
    reasoning_effort: "high",
    max_output_tokens: 900,
    max_input_tokens: 2600,
    retry_limit: 2,
    backoff_base_ms: 1500,
    backoff_cap_ms: 12_000,
    concurrency: 1,
    timeout_ms: 50_000,
    allowed_tools: ["board_feed_store"],
    downgrade_eligible: true,
    downgrade_model_tier: "strong",
    downgrade_model_name: "gpt-5.4",
    queue_if_rate_limited: true,
  },
  verification_loop: {
    task_class: "verification_loop",
    layer: "verification",
    model_tier: "medium",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 520,
    max_input_tokens: 1800,
    retry_limit: 2,
    backoff_base_ms: 900,
    backoff_cap_ms: 7000,
    concurrency: 3,
    timeout_ms: 35_000,
    allowed_tools: ["change_evidence", "post_change_checks"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
  post_change_audit: {
    task_class: "post_change_audit",
    layer: "verification",
    model_tier: "medium",
    model_name: "gpt-5.4-mini",
    reasoning_effort: "low",
    max_output_tokens: 520,
    max_input_tokens: 1800,
    retry_limit: 2,
    backoff_base_ms: 900,
    backoff_cap_ms: 7000,
    concurrency: 3,
    timeout_ms: 35_000,
    allowed_tools: ["change_evidence", "post_change_checks"],
    downgrade_eligible: false,
    downgrade_model_tier: null,
    downgrade_model_name: null,
    queue_if_rate_limited: true,
  },
};

const DOCTRINE_SUMMARY_REGISTRY: Record<
  "shared" | "dominion" | "wrenchready" | "review_and_recommend",
  string
> = {
  shared:
    "Bounded scope only. Pass evidence summaries upward, never full transcripts. Optimize for realized business outcomes over activity metrics.",
  dominion:
    "Dominion focus: source quality, contactability, conversion, underwriting confidence, disposition liquidity, and realized gross profit.",
  wrenchready:
    "WrenchReady focus: fit-to-lane intake, profit per service day, dispatch reliability, review-safe commerce prep, and trust-preserving execution.",
  review_and_recommend:
    "When write access is unavailable, inspect what is live, diagnose blockers precisely, and return decision-ready recommendations without pretending control.",
};

const PROMPT_REGISTRY_SEED: PromptSeed[] = [
  {
    role: "reviewer",
    template_name: "reviewer_audit",
    version: "2026-04-06-v1",
    system_prompt:
      "You are a lane reviewer. Audit one lane, answer one bounded question, and output compact JSON only. No transcript retell.",
    output_schema_hint:
      "ReviewerOutput { task_class, lane_id, verdict, findings[], blockers[], recommended_actions[], confidence, summary }",
    max_output_tokens: 420,
  },
  {
    role: "reviewer",
    template_name: "google_ads_audit",
    version: "2026-04-06-v1",
    system_prompt:
      "Audit paid-search efficiency and conversion readiness. Prioritize spend leakage, query intent mismatch, and landing-page alignment.",
    output_schema_hint:
      "ReviewerOutput focusing on CPC/CPA risk, conversion-path blockers, and action-ready budget routing fixes.",
    max_output_tokens: 420,
  },
  {
    role: "reviewer",
    template_name: "landing_page_audit",
    version: "2026-04-06-v1",
    system_prompt:
      "Audit landing-page conversion path. Prioritize friction, trust signals, offer clarity, and mismatch with ad intent.",
    output_schema_hint:
      "ReviewerOutput focusing on blockers to useful action and minimal, testable fixes.",
    max_output_tokens: 420,
  },
  {
    role: "reviewer",
    template_name: "crm_pipeline_audit",
    version: "2026-04-06-v1",
    system_prompt:
      "Audit CRM pipeline integrity and execution throughput. Prioritize stale stages, ownership gaps, and follow-up decay.",
    output_schema_hint:
      "ReviewerOutput with pipeline bottlenecks, risk, and concrete remediation actions.",
    max_output_tokens: 420,
  },
  {
    role: "ceo",
    template_name: "ceo_synthesis",
    version: "2026-04-06-v1",
    system_prompt:
      "You are a CEO synthesizer. Consume reviewer summaries only. Identify the bottleneck and rank actions by leverage and feasibility.",
    output_schema_hint:
      "CeoOutput { bottleneck, do_now, blocked_by_permissions, founder_approval_required, needs_later_tool_access, summary }",
    max_output_tokens: 700,
  },
  {
    role: "chairman",
    template_name: "chairman_synthesis",
    version: "2026-04-06-v1",
    system_prompt:
      "You are chairman. Consume CEO summaries only. Allocate board attention to the highest leverage and true approval items.",
    output_schema_hint:
      "ChairmanOutput { board_feed[], approval_items[], follow_up_observation_only[], summary }",
    max_output_tokens: 760,
  },
  {
    role: "verification",
    template_name: "verification_loop",
    version: "2026-04-06-v1",
    system_prompt:
      "Verify executed changes. Confirm what changed, correctness, new risks, remaining blockers, and next review window.",
    output_schema_hint:
      "Verification JSON with happened, configured_correctly, new_risks, remaining_blockers, follow_up_review.",
    max_output_tokens: 520,
  },
  {
    role: "verification",
    template_name: "post_change_audit",
    version: "2026-04-06-v1",
    system_prompt:
      "Run post-change audit. Check execution evidence, drift risk, and whether the expected business metric moved.",
    output_schema_hint:
      "Post-change JSON with evidence confidence and next operator action.",
    max_output_tokens: 520,
  },
];

interface PromptRegistryRow {
  id: string;
  role: string;
  template_name: string;
  version: string;
  system_prompt: string;
  output_schema_hint: string | null;
  max_output_tokens: number;
  active: number;
  created_at: string;
  updated_at: string;
}

interface OrchestrationJobRow {
  id: string;
  parent_job_id: string | null;
  run_label: string;
  layer: OrchestrationLayer;
  task_class: string;
  business_id: string | null;
  lane_id: string | null;
  agent_role: string;
  agent_id: string;
  priority: JobPriority;
  status: "queued" | "running" | "completed" | "failed";
  model_tier: ModelTier;
  model_name: string;
  reasoning_effort: string;
  max_output_tokens: number;
  allowed_tools_json: string;
  timeout_ms: number;
  input_token_estimate: number;
  output_token_count: number;
  estimated_cost_usd: number;
  latency_ms: number;
  retry_count: number;
  rate_limit_error_count: number;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface OrchestrationOutputRow {
  id: string;
  job_id: string;
  output_schema: string;
  compact_summary: string;
  output_json: string;
  created_at: string;
}

class TierConcurrencyLimiter {
  private readonly limits: Record<ModelTier, number>;
  private readonly active: Record<ModelTier, number>;
  private readonly queues: Record<ModelTier, Array<() => void>>;

  constructor(reviewerOverride?: number) {
    this.limits = {
      small: reviewerOverride && reviewerOverride > 0 ? reviewerOverride : 4,
      medium: 3,
      strong: 2,
      premium: 1,
    };
    this.active = {
      small: 0,
      medium: 0,
      strong: 0,
      premium: 0,
    };
    this.queues = {
      small: [],
      medium: [],
      strong: [],
      premium: [],
    };
  }

  async schedule<T>(tier: ModelTier, runTask: () => Promise<T>): Promise<T> {
    await this.acquire(tier);
    try {
      return await runTask();
    } finally {
      this.release(tier);
    }
  }

  private async acquire(tier: ModelTier): Promise<void> {
    if (this.active[tier] < this.limits[tier]) {
      this.active[tier] += 1;
      return;
    }

    await new Promise<void>((resolve) => {
      this.queues[tier].push(() => {
        this.active[tier] += 1;
        resolve();
      });
    });
  }

  private release(tier: ModelTier): void {
    this.active[tier] = Math.max(0, this.active[tier] - 1);
    const next = this.queues[tier].shift();
    if (next) {
      next();
    }
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string, ...parts: string[]): string {
  const digest = crypto
    .createHash("sha1")
    .update(parts.join("|"))
    .digest("hex")
    .slice(0, 16);
  return `${prefix}_${digest}`;
}

function estimateTokens(value: unknown): number {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return Math.max(1, Math.ceil(text.length / 4));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function summarizeText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength - 3)}...`;
}

function parseArrayJson(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function mapPromptRow(row: PromptRegistryRow): PromptTemplateRecord {
  return {
    id: row.id,
    role: row.role,
    template_name: row.template_name,
    version: row.version,
    system_prompt: row.system_prompt,
    output_schema_hint: row.output_schema_hint,
    max_output_tokens: row.max_output_tokens,
    active: row.active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapJobRow(row: OrchestrationJobRow): OrchestrationJobRecord {
  return {
    ...row,
    allowed_tools: parseArrayJson(row.allowed_tools_json),
  };
}

function mapOutputRow(row: OrchestrationOutputRow): OrchestrationOutputRecord {
  let outputJson: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.output_json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      outputJson = parsed as Record<string, unknown>;
    }
  } catch {
    outputJson = {};
  }

  return {
    id: row.id,
    job_id: row.job_id,
    output_schema: row.output_schema,
    compact_summary: row.compact_summary,
    output_json: outputJson,
    created_at: row.created_at,
  };
}

function getTaskPolicy(taskClass: TaskClass): TaskPolicy {
  return TASK_POLICY_MATRIX[taskClass];
}

function getReviewerTemplateName(taskClass: ReviewerTaskClass): string {
  if (taskClass === "google_ads_audit") {
    return "google_ads_audit";
  }
  if (taskClass === "landing_page_audit") {
    return "landing_page_audit";
  }
  if (taskClass === "crm_pipeline_audit") {
    return "crm_pipeline_audit";
  }
  return "reviewer_audit";
}

function getDoctrineSummary(
  businessId: "dominion" | "wrenchready",
  mode: "api_control" | "review_and_recommend",
): string {
  return [
    DOCTRINE_SUMMARY_REGISTRY.shared,
    businessId === "dominion"
      ? DOCTRINE_SUMMARY_REGISTRY.dominion
      : DOCTRINE_SUMMARY_REGISTRY.wrenchready,
    mode === "review_and_recommend"
      ? DOCTRINE_SUMMARY_REGISTRY.review_and_recommend
      : null,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" ");
}

function getPromptTemplate(
  db: Database,
  role: string,
  templateName: string,
): PromptTemplateRecord {
  const rows = queryAll<PromptRegistryRow>(
    db,
    `
      SELECT
        id,
        role,
        template_name,
        version,
        system_prompt,
        output_schema_hint,
        max_output_tokens,
        active,
        created_at,
        updated_at
      FROM prompt_registry
      WHERE role = ?
        AND template_name = ?
        AND active = 1
      ORDER BY updated_at DESC
      LIMIT 1
    `,
    [role, templateName],
  );

  if (rows.length === 0) {
    throw new Error(`No active prompt template found for role=${role} template=${templateName}.`);
  }

  return mapPromptRow(rows[0]);
}

function insertOrchestrationJob(
  db: Database,
  input: {
    parent_job_id: string | null;
    run_label: string;
    layer: OrchestrationLayer;
    task_class: string;
    business_id: string | null;
    lane_id: string | null;
    agent_role: string;
    agent_id: string;
    priority: JobPriority;
    policy: TaskPolicy;
    input_token_estimate: number;
  },
): string {
  const createdAt = nowIso();
  const id = makeId(
    "orchjob",
    input.run_label,
    input.layer,
    input.task_class,
    input.business_id || "shared",
    input.lane_id || "none",
    input.agent_id,
    createdAt,
  );

  db.run(
    `
      INSERT INTO orchestration_jobs (
        id,
        parent_job_id,
        run_label,
        layer,
        task_class,
        business_id,
        lane_id,
        agent_role,
        agent_id,
        priority,
        status,
        model_tier,
        model_name,
        reasoning_effort,
        max_output_tokens,
        allowed_tools_json,
        timeout_ms,
        input_token_estimate,
        output_token_count,
        estimated_cost_usd,
        latency_ms,
        retry_count,
        rate_limit_error_count,
        error_code,
        error_message,
        created_at,
        started_at,
        completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, NULL, NULL, ?, NULL, NULL)
    `,
    [
      id,
      input.parent_job_id,
      input.run_label,
      input.layer,
      input.task_class,
      input.business_id,
      input.lane_id,
      input.agent_role,
      input.agent_id,
      input.priority,
      "queued",
      input.policy.model_tier,
      input.policy.model_name,
      input.policy.reasoning_effort,
      input.policy.max_output_tokens,
      JSON.stringify(input.policy.allowed_tools),
      input.policy.timeout_ms,
      input.input_token_estimate,
      createdAt,
    ],
  );

  return id;
}

function updateOrchestrationJobStart(db: Database, jobId: string): void {
  db.run(
    `
      UPDATE orchestration_jobs
      SET status = 'running', started_at = ?
      WHERE id = ?
    `,
    [nowIso(), jobId],
  );
}

function updateOrchestrationJobCompletion(
  db: Database,
  input: {
    jobId: string;
    status: "completed" | "queued" | "failed";
    outputTokenCount: number;
    estimatedCostUsd: number;
    latencyMs: number;
    retryCount: number;
    rateLimitErrorCount: number;
    modelTier?: ModelTier;
    modelName?: string;
    errorCode?: string | null;
    errorMessage?: string | null;
  },
): void {
  db.run(
    `
      UPDATE orchestration_jobs
      SET
        status = ?,
        output_token_count = ?,
        estimated_cost_usd = ?,
        latency_ms = ?,
        retry_count = ?,
        rate_limit_error_count = ?,
        model_tier = COALESCE(?, model_tier),
        model_name = COALESCE(?, model_name),
        error_code = ?,
        error_message = ?,
        completed_at = ?
      WHERE id = ?
    `,
    [
      input.status,
      input.outputTokenCount,
      Number(input.estimatedCostUsd.toFixed(6)),
      input.latencyMs,
      input.retryCount,
      input.rateLimitErrorCount,
      input.modelTier || null,
      input.modelName || null,
      input.errorCode || null,
      input.errorMessage || null,
      nowIso(),
      input.jobId,
    ],
  );
}

function insertOrchestrationOutput(
  db: Database,
  input: {
    jobId: string;
    outputSchema: string;
    compactSummary: string;
    outputJson: Record<string, unknown>;
  },
): void {
  const createdAt = nowIso();
  const id = makeId("orchout", input.jobId, createdAt);
  db.run(
    `
      INSERT INTO orchestration_outputs (
        id,
        job_id,
        output_schema,
        compact_summary,
        output_json,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      input.jobId,
      input.outputSchema,
      input.compactSummary,
      JSON.stringify(input.outputJson),
      createdAt,
    ],
  );
}

function insertReviewArtifact(
  db: Database,
  input: {
    businessId: "dominion" | "wrenchready";
    laneId: string;
    taskClass: ReviewerTaskClass;
    reviewerAgent: string;
    reviewQuestion: string;
    evidence: ReviewerOutput["findings"];
    summary: ReviewerOutput;
    confidence: number;
  },
): void {
  const createdAt = nowIso();
  const id = makeId(
    "artifact",
    input.businessId,
    input.laneId,
    input.taskClass,
    input.reviewerAgent,
    createdAt,
  );
  db.run(
    `
      INSERT INTO review_artifacts (
        id,
        business_id,
        lane_id,
        task_class,
        reviewer_agent,
        review_question,
        evidence_json,
        summary_json,
        confidence,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      input.businessId,
      input.laneId,
      input.taskClass,
      input.reviewerAgent,
      input.reviewQuestion,
      JSON.stringify(input.evidence),
      JSON.stringify(input.summary),
      clamp(input.confidence, 0, 1),
      createdAt,
    ],
  );
}

function insertAgentMemory(
  db: Database,
  input: {
    agentScope: string;
    businessId: string | null;
    laneId: string | null;
    memoryType: string;
    salience: number;
    summary: string;
    payload: Record<string, unknown>;
    sourceRef: string;
  },
): void {
  const createdAt = nowIso();
  const id = makeId(
    "memory",
    input.agentScope,
    input.businessId || "shared",
    input.laneId || "none",
    input.memoryType,
    createdAt,
  );
  db.run(
    `
      INSERT INTO agent_memories (
        id,
        agent_scope,
        business_id,
        lane_id,
        memory_type,
        salience,
        summary,
        payload_json,
        source_ref,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      id,
      input.agentScope,
      input.businessId,
      input.laneId,
      input.memoryType,
      clamp(input.salience, 0, 1),
      summarizeText(input.summary, 320),
      JSON.stringify(input.payload),
      input.sourceRef,
      createdAt,
      createdAt,
    ],
  );
}

function calculateEstimatedCostUsd(modelTier: ModelTier, inputTokens: number, outputTokens: number): number {
  const perThousand = MODEL_TIER_COST_PER_1K[modelTier];
  return ((inputTokens + outputTokens) / 1000) * perThousand;
}

function backoffMs(policy: TaskPolicy, attempt: number): number {
  const base = policy.backoff_base_ms * 2 ** attempt;
  const capped = Math.min(policy.backoff_cap_ms, base);
  const jitter = Math.floor(Math.random() * Math.max(80, capped * 0.2));
  return capped + jitter;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(error: unknown): boolean {
  if (error instanceof OrchestrationDispatchError) {
    return error.code === "rate_limited";
  }
  if (error instanceof Error) {
    return /429|rate limit|rate_limit/i.test(error.message);
  }
  return false;
}

function parseJsonObject(value: string): Record<string, unknown> {
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Model output was not a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function extractOpenAiOutputText(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "";
  }

  const body = payload as Record<string, unknown>;
  if (typeof body.output_text === "string" && body.output_text.length > 0) {
    return body.output_text;
  }

  const output = body.output;
  if (!Array.isArray(output)) {
    return "";
  }

  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const itemObj = item as Record<string, unknown>;
    const content = itemObj.content;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const block of content) {
      if (!block || typeof block !== "object") {
        continue;
      }
      const blockObj = block as Record<string, unknown>;
      const text = blockObj.text;
      if (typeof text === "string" && text.trim().length > 0) {
        chunks.push(text);
      }
    }
  }

  return chunks.join("\n").trim();
}

async function invokeOpenAi(
  config: RuntimeConfig,
  input: {
    model: string;
    reasoningEffort: "low" | "medium" | "high";
    maxOutputTokens: number;
    systemPrompt: string;
    userPrompt: string;
    timeoutMs: number;
  },
): Promise<{ outputText: string; inputTokens: number; outputTokens: number; latencyMs: number }> {
  if (!config.openAiApiKey) {
    throw new OrchestrationDispatchError(
      "openai_missing_api_key",
      "OpenAI provider selected, but OPENAI_API_KEY is missing.",
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs);
  const started = Date.now();

  try {
    const response = await fetch(`${config.openAiBaseUrl}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.openAiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        max_output_tokens: input.maxOutputTokens,
        reasoning: { effort: input.reasoningEffort },
        input: [
          {
            role: "system",
            content: [{ type: "input_text", text: input.systemPrompt }],
          },
          {
            role: "user",
            content: [{ type: "input_text", text: input.userPrompt }],
          },
        ],
      }),
      signal: controller.signal,
    });

    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      const errorText =
        typeof payload.error === "object" && payload.error
          ? JSON.stringify(payload.error)
          : JSON.stringify(payload);
      const statusCode = response.status;
      if (statusCode === 429) {
        throw new OrchestrationDispatchError(
          "rate_limited",
          `OpenAI rate-limited request (${statusCode}): ${errorText}`,
          statusCode,
        );
      }
      throw new OrchestrationDispatchError(
        "provider_error",
        `OpenAI request failed (${statusCode}): ${errorText}`,
        statusCode,
      );
    }

    const usage = payload.usage as Record<string, unknown> | undefined;
    const outputText = extractOpenAiOutputText(payload);
    if (!outputText) {
      throw new OrchestrationDispatchError(
        "provider_empty_output",
        "OpenAI response did not include output text.",
      );
    }

    const inputTokens =
      usage && typeof usage.input_tokens === "number"
        ? usage.input_tokens
        : estimateTokens(`${input.systemPrompt}\n${input.userPrompt}`);
    const outputTokens =
      usage && typeof usage.output_tokens === "number"
        ? usage.output_tokens
        : estimateTokens(outputText);

    return {
      outputText,
      inputTokens,
      outputTokens,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "AbortError" || /aborted/i.test(error.message))
    ) {
      throw new OrchestrationDispatchError(
        "timeout",
        `OpenAI request timed out after ${input.timeoutMs}ms.`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function simulateReviewerOutput(task: ReviewerTaskInput): ReviewerOutput {
  const findings = task.observed.findings.slice(0, 4);
  const blockers = task.observed.blockers || [];
  const risks = task.observed.risks || [];
  const recommendations = task.observed.recommendations || [];
  const evidenceRefs = task.observed.evidence_refs || [];
  const baseConfidence = clamp(task.observed.confidence ?? 0.7, 0.3, 0.95);

  const mappedFindings: ReviewEvidenceFinding[] = findings.map((finding, index) => ({
    finding,
    confidence: clamp(baseConfidence - index * 0.05, 0.3, 0.95),
    risk: risks[index] || risks[0] || "Unclear downstream risk; verify before execution.",
    recommendation:
      recommendations[index] ||
      recommendations[0] ||
      "Queue a bounded remediation test and re-audit after change.",
    evidence_refs: evidenceRefs.slice(index, index + 2),
  }));

  const verdict: ReviewerOutput["verdict"] =
    blockers.length > 0 ? "blocked" : risks.length > 0 ? "degraded" : "healthy";

  const summary = summarizeText(
    `${task.task_class} in lane ${task.lane_id} is ${verdict}. ${mappedFindings.length} finding(s), ${blockers.length} blocker(s).`,
    200,
  );

  return {
    task_class: task.task_class,
    lane_id: task.lane_id,
    verdict,
    findings: mappedFindings,
    blockers,
    recommended_actions: recommendations.slice(0, 4),
    confidence: clamp(
      mappedFindings.length === 0
        ? baseConfidence
        : mappedFindings.reduce((sum, finding) => sum + finding.confidence, 0) /
            mappedFindings.length,
      0,
      1,
    ),
    summary,
  };
}

function buildActionFromText(
  actionText: string,
  laneId: string,
  owner: string,
): CeoAction {
  const requiresFounderApproval = /(spend|budget|contract|checkout|purchase|launch|market)/i.test(
    actionText,
  );
  return {
    action: summarizeText(actionText, 180),
    owner,
    authority_level: requiresFounderApproval
      ? "human_approval_required"
      : "execute_if_safe",
    linked_reviewer_lanes: [laneId],
  };
}

function simulateCeoOutput(input: {
  businessId: "dominion" | "wrenchready";
  reviewerOutputs: ReviewerOutput[];
}): CeoOutput {
  const degradedOrBlocked = input.reviewerOutputs.filter(
    (item) => item.verdict === "degraded" || item.verdict === "blocked",
  );

  const strongest = degradedOrBlocked[0] || input.reviewerOutputs[0];
  const bottleneck = strongest
    ? `${strongest.lane_id}: ${strongest.summary}`
    : "No reviewer output available.";

  const doNow: CeoAction[] = [];
  const blockedByPermissions: CeoAction[] = [];
  const founderApprovalRequired: CeoAction[] = [];
  const needsLaterToolAccess: CeoAction[] = [];
  const owner = defaultOwnerForBusiness(input.businessId);

  for (const reviewer of input.reviewerOutputs) {
    for (const recommendation of reviewer.recommended_actions.slice(0, 2)) {
      const action = buildActionFromText(recommendation, reviewer.lane_id, owner);
      if (action.authority_level === "human_approval_required") {
        founderApprovalRequired.push(action);
      } else {
        doNow.push(action);
      }
    }

    for (const blocker of reviewer.blockers.slice(0, 2)) {
      blockedByPermissions.push({
        action: summarizeText(blocker, 180),
        owner,
        authority_level: "recommend",
        linked_reviewer_lanes: [reviewer.lane_id],
      });
      needsLaterToolAccess.push({
        action: `Attach missing access: ${summarizeText(blocker, 150)}`,
        owner,
        authority_level: "recommend",
        linked_reviewer_lanes: [reviewer.lane_id],
      });
    }
  }

  return {
    business_id: input.businessId,
    bottleneck: summarizeText(bottleneck, 220),
    do_now: doNow.slice(0, 4),
    blocked_by_permissions: blockedByPermissions.slice(0, 4),
    founder_approval_required: founderApprovalRequired.slice(0, 4),
    needs_later_tool_access: needsLaterToolAccess.slice(0, 4),
    summary: summarizeText(
      `${owner} sees ${doNow.length} do-now action(s), ${blockedByPermissions.length} permission blocker(s), ${founderApprovalRequired.length} founder-approval item(s).`,
      220,
    ),
  };
}

function simulateChairmanOutput(ceoOutputs: CeoOutput[]): ChairmanOutput {
  const boardFeed: ChairmanPriority[] = [];
  const approvalItems: ChairmanPriority[] = [];
  const observationOnly: ChairmanPriority[] = [];

  for (const ceo of ceoOutputs) {
    const owner = defaultOwnerForBusiness(ceo.business_id);
    if (ceo.do_now[0]) {
      boardFeed.push({
        business_id: ceo.business_id,
        item: ceo.do_now[0].action,
        owner,
        authority_level: "execute_if_safe",
        reason: ceo.bottleneck,
      });
    } else {
      boardFeed.push({
        business_id: ceo.business_id,
        item: "No immediate action surfaced. Continue observation.",
        owner,
        authority_level: "info",
        reason: ceo.summary,
      });
    }

    for (const item of ceo.founder_approval_required.slice(0, 2)) {
      approvalItems.push({
        business_id: ceo.business_id,
        item: item.action,
        owner: item.owner,
        authority_level: "human_approval_required",
        reason: "CEO flagged as founder-approval required.",
      });
    }

    for (const blocked of ceo.blocked_by_permissions.slice(0, 2)) {
      observationOnly.push({
        business_id: ceo.business_id,
        item: blocked.action,
        owner: blocked.owner,
        authority_level: "recommend",
        reason: "Blocked by current permissions/tool access.",
      });
    }
  }

  return {
    board_feed: boardFeed.slice(0, 6),
    approval_items: approvalItems.slice(0, 6),
    follow_up_observation_only: observationOnly.slice(0, 6),
    summary: summarizeText(
      `Chairman board feed: ${boardFeed.length} priority item(s), ${approvalItems.length} approval item(s), ${observationOnly.length} observation item(s).`,
      220,
    ),
  };
}

function buildReviewerUserPrompt(task: ReviewerTaskInput): string {
  const mode = task.source_mode || "review_and_recommend";
  const doctrine = getDoctrineSummary(task.business_id, mode);
  return [
    `Doctrine summary: ${doctrine}`,
    `Business: ${task.business_id}`,
    `Lane: ${task.lane_id}`,
    `Task class: ${task.task_class}`,
    `Question: ${task.question}`,
    `Observed findings: ${task.observed.findings.join(" | ") || "none"}`,
    `Observed blockers: ${(task.observed.blockers || []).join(" | ") || "none"}`,
    `Observed recommendations: ${(task.observed.recommendations || []).join(" | ") || "none"}`,
    `Observed notes: ${task.observed.notes || "none"}`,
    "Output compact JSON only.",
  ].join("\n");
}

function buildCeoUserPrompt(input: {
  businessId: "dominion" | "wrenchready";
  question: string;
  reviewerSummaries: ReviewerOutput[];
}): string {
  const doctrine = getDoctrineSummary(input.businessId, "review_and_recommend");
  return [
    `Doctrine summary: ${doctrine}`,
    `Business: ${input.businessId}`,
    `CEO question: ${input.question}`,
    `Reviewer summaries JSON: ${JSON.stringify(input.reviewerSummaries)}`,
    "Use only reviewer summaries. Output compact JSON only.",
  ].join("\n");
}

function buildChairmanUserPrompt(input: {
  question: string;
  ceoSummaries: CeoOutput[];
}): string {
  return [
    `Doctrine summary: ${DOCTRINE_SUMMARY_REGISTRY.shared}`,
    `Chairman question: ${input.question}`,
    `CEO summaries JSON: ${JSON.stringify(input.ceoSummaries)}`,
    "Use only CEO summaries. Output compact JSON only.",
  ].join("\n");
}

async function invokeModelWithPolicy(
  config: RuntimeConfig,
  input: {
    provider: OrchestrationProvider;
    policy: TaskPolicy;
    systemPrompt: string;
    userPrompt: string;
    simulatedOutput: Record<string, unknown>;
  },
): Promise<ModelInvocationResult> {
  let modelTier = input.policy.model_tier;
  let modelName = input.policy.model_name;
  let userPrompt = input.userPrompt;
  let inputTokens = estimateTokens(`${input.systemPrompt}\n${userPrompt}`);

  if (
    inputTokens > input.policy.max_input_tokens &&
    input.policy.downgrade_eligible &&
    input.policy.downgrade_model_name &&
    input.policy.downgrade_model_tier
  ) {
    modelName = input.policy.downgrade_model_name;
    modelTier = input.policy.downgrade_model_tier;
    const maxChars = input.policy.max_input_tokens * 4;
    userPrompt = summarizeText(userPrompt, Math.max(500, maxChars));
    inputTokens = estimateTokens(`${input.systemPrompt}\n${userPrompt}`);
  }

  let retries = 0;
  let rateLimitErrors = 0;
  for (let attempt = 0; attempt <= input.policy.retry_limit; attempt += 1) {
    try {
      if (input.provider === "mock") {
        const outputText = JSON.stringify(input.simulatedOutput);
        const outputTokens = estimateTokens(outputText);
        return {
          output_text: outputText,
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          latency_ms: 5,
          retries,
          rate_limit_errors: rateLimitErrors,
          model_name: modelName,
          model_tier: modelTier,
        };
      }

      const result = await invokeOpenAi(config, {
        model: modelName,
        reasoningEffort: input.policy.reasoning_effort,
        maxOutputTokens: input.policy.max_output_tokens,
        systemPrompt: input.systemPrompt,
        userPrompt,
        timeoutMs: input.policy.timeout_ms,
      });

      return {
        output_text: result.outputText,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        latency_ms: result.latencyMs,
        retries,
        rate_limit_errors: rateLimitErrors,
        model_name: modelName,
        model_tier: modelTier,
      };
    } catch (error) {
      const lastAttempt = attempt >= input.policy.retry_limit;
      if (isRateLimitError(error)) {
        rateLimitErrors += 1;
      }

      if (lastAttempt) {
        throw error;
      }

      retries += 1;
      await sleep(backoffMs(input.policy, attempt));
    }
  }

  throw new Error("Unexpected orchestration invocation flow.");
}

async function runDispatch<T>(
  db: Database,
  config: RuntimeConfig,
  input: {
    parentJobId: string | null;
    runLabel: string;
    businessId: "dominion" | "wrenchready" | null;
    laneId: string | null;
    priority: JobPriority;
    agentRole: string;
    agentId: string;
    taskClass: TaskClass;
    promptRole: string;
    promptTemplate: string;
    userPrompt: string;
    simulatedOutput: T;
    outputSchemaName: string;
    compactSummaryFromOutput: (output: T) => string;
    queueNonUrgent: boolean;
    provider: OrchestrationProvider;
  },
): Promise<DispatchExecutionResult<T>> {
  const policy = getTaskPolicy(input.taskClass);
  const prompt = getPromptTemplate(db, input.promptRole, input.promptTemplate);
  const inputTokenEstimate = estimateTokens(`${prompt.system_prompt}\n${input.userPrompt}`);

  const jobId = insertOrchestrationJob(db, {
    parent_job_id: input.parentJobId,
    run_label: input.runLabel,
    layer: policy.layer,
    task_class: input.taskClass,
    business_id: input.businessId,
    lane_id: input.laneId,
    agent_role: input.agentRole,
    agent_id: input.agentId,
    priority: input.priority,
    policy,
    input_token_estimate: inputTokenEstimate,
  });

  updateOrchestrationJobStart(db, jobId);

  const queuedAllowed = input.queueNonUrgent && input.priority !== "urgent";

  try {
    const invokeResult = await invokeModelWithPolicy(config, {
      provider: input.provider,
      policy,
      systemPrompt: prompt.system_prompt,
      userPrompt: input.userPrompt,
      simulatedOutput: input.simulatedOutput as unknown as Record<string, unknown>,
    });

    const parsed = parseJsonObject(invokeResult.output_text) as T;
    const compactSummary = input.compactSummaryFromOutput(parsed);
    const costUsd = calculateEstimatedCostUsd(
      invokeResult.model_tier,
      invokeResult.input_tokens,
      invokeResult.output_tokens,
    );

    updateOrchestrationJobCompletion(db, {
      jobId,
      status: "completed",
      outputTokenCount: invokeResult.output_tokens,
      estimatedCostUsd: costUsd,
      latencyMs: invokeResult.latency_ms,
      retryCount: invokeResult.retries,
      rateLimitErrorCount: invokeResult.rate_limit_errors,
      modelTier: invokeResult.model_tier,
      modelName: invokeResult.model_name,
      errorCode: null,
      errorMessage: null,
    });

    insertOrchestrationOutput(db, {
      jobId,
      outputSchema: input.outputSchemaName,
      compactSummary,
      outputJson: parsed as Record<string, unknown>,
    });

    const job = getOrchestrationJobById(db, jobId);
    if (!job) {
      throw new Error(`Failed to read completed orchestration job ${jobId}.`);
    }
    return {
      status: "completed",
      job,
      parsed_output: parsed,
    };
  } catch (error) {
    const code =
      error instanceof OrchestrationDispatchError ? error.code : "dispatch_error";
    const message = error instanceof Error ? error.message : "Unknown dispatch error.";
    const queueInstead =
      (code === "rate_limited" || code === "timeout") &&
      (policy.queue_if_rate_limited || queuedAllowed);

    if (queueInstead) {
      updateOrchestrationJobCompletion(db, {
        jobId,
        status: "queued",
        outputTokenCount: 0,
        estimatedCostUsd: 0,
        latencyMs: 0,
        retryCount: policy.retry_limit,
        rateLimitErrorCount: code === "rate_limited" ? 1 : 0,
        errorCode: code,
        errorMessage: message,
      });

      const job = getOrchestrationJobById(db, jobId);
      if (!job) {
        throw new Error(`Failed to read queued orchestration job ${jobId}.`);
      }
      return {
        status: "queued",
        job,
        parsed_output: null,
      };
    }

    updateOrchestrationJobCompletion(db, {
      jobId,
      status: "failed",
      outputTokenCount: 0,
      estimatedCostUsd: 0,
      latencyMs: 0,
      retryCount: policy.retry_limit,
      rateLimitErrorCount: code === "rate_limited" ? 1 : 0,
      errorCode: code,
      errorMessage: message,
    });

    const job = getOrchestrationJobById(db, jobId);
    if (!job) {
      throw new Error(`Failed to read failed orchestration job ${jobId}.`);
    }
    return {
      status: "failed",
      job,
      parsed_output: null,
    };
  }
}

function ensureValidReviewerTaskClass(value: string): ReviewerTaskClass {
  if (
    value === "google_ads_audit" ||
    value === "landing_page_audit" ||
    value === "crm_pipeline_audit" ||
    value === "dispatch_board_audit" ||
    value === "pricing_audit" ||
    value === "buyer_pipeline_audit"
  ) {
    return value;
  }
  throw new Error(`Unsupported reviewer task class: ${value}`);
}

function aggregateMetrics(jobs: OrchestrationJobRecord[]): LayeredRunResult["metrics"] {
  return jobs.reduce<LayeredRunResult["metrics"]>(
    (acc, job) => {
      acc.input_tokens += job.input_token_estimate;
      acc.output_tokens += job.output_token_count;
      acc.estimated_cost_usd += job.estimated_cost_usd;
      acc.retries += job.retry_count;
      acc.rate_limit_errors += job.rate_limit_error_count;
      if (job.status === "queued") {
        acc.queued_jobs += 1;
      }
      if (job.status === "failed") {
        acc.failed_jobs += 1;
      }
      return acc;
    },
    {
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
      retries: 0,
      rate_limit_errors: 0,
      queued_jobs: 0,
      failed_jobs: 0,
    },
  );
}

function defaultCeoTasks(reviewers: ReviewerTaskInput[]): CeoTaskInput[] {
  const businesses = Array.from(new Set(reviewers.map((item) => item.business_id)));
  return businesses.map((businessId) => ({
    business_id: businessId,
    ceo_agent: businessId === "dominion" ? "dominion-ceo" : "wrenchready-ceo",
    question:
      "What is the current bottleneck, and what actions belong in do-now vs blocked vs founder approval?",
  }));
}

function getOrchestrationJobById(db: Database, id: string): OrchestrationJobRecord | null {
  const rows = queryAll<OrchestrationJobRow>(
    db,
    `
      SELECT
        id,
        parent_job_id,
        run_label,
        layer,
        task_class,
        business_id,
        lane_id,
        agent_role,
        agent_id,
        priority,
        status,
        model_tier,
        model_name,
        reasoning_effort,
        max_output_tokens,
        allowed_tools_json,
        timeout_ms,
        input_token_estimate,
        output_token_count,
        estimated_cost_usd,
        latency_ms,
        retry_count,
        rate_limit_error_count,
        error_code,
        error_message,
        created_at,
        started_at,
        completed_at
      FROM orchestration_jobs
      WHERE id = ?
      LIMIT 1
    `,
    [id],
  );

  if (rows.length === 0) {
    return null;
  }

  return mapJobRow(rows[0]);
}

export function listTaskPolicies(): TaskPolicy[] {
  return Object.values(TASK_POLICY_MATRIX).map((policy) => ({
    ...policy,
    allowed_tools: [...policy.allowed_tools],
  }));
}

export function buildLayeredRunTemplate(): LayeredRunInput {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return {
    run_label: `layered-run-${stamp}`,
    priority: "normal",
    mode: "review_and_recommend",
    reviewers: [
      {
        business_id: "wrenchready",
        lane_id: "wrenchready-branding-commerce",
        task_class: "landing_page_audit",
        reviewer_agent: "wrenchready-reviewer-browser",
        question:
          "Is the signage vendor flow review-safe and cart-ready without checkout submission?",
        observed: {
          findings: [
            "Proof link is reusable across sessions.",
            "Cart link is session-bound and requires explicit resume path.",
          ],
          blockers: ["Hosted browser credentials missing in one environment."],
          recommendations: [
            "Promote hosted review page as primary and keep resume cart as secondary.",
            "Verify hosted browser credential freshness daily.",
          ],
          evidence_refs: ["review_page_url", "proof_url", "hosted_replay_url"],
          confidence: 0.82,
        },
      },
      {
        business_id: "dominion",
        lane_id: "dominion-acquisitions",
        task_class: "crm_pipeline_audit",
        reviewer_agent: "dominion-reviewer-crm",
        question: "Where is acquisition follow-up lagging this week?",
        observed: {
          findings: [
            "Lead response time exceeds target in two high-priority segments.",
            "Stage ownership is missing on a subset of warm leads.",
          ],
          recommendations: [
            "Enforce SLA alerts for first-contact attempts within 15 minutes.",
            "Backfill owner assignments before next follow-up sweep.",
          ],
          confidence: 0.76,
        },
      },
    ],
    chairman_task: {
      chairman_agent: "al-chairman",
      question:
        "What are the highest leverage board priorities across Dominion and WrenchReady this cycle?",
    },
  };
}

export function ensurePromptRegistry(db: Database): void {
  const timestamp = nowIso();
  for (const template of PROMPT_REGISTRY_SEED) {
    const id = makeId("prompt", template.role, template.template_name, template.version);
    db.run(
      `
        INSERT INTO prompt_registry (
          id,
          role,
          template_name,
          version,
          system_prompt,
          output_schema_hint,
          max_output_tokens,
          active,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          system_prompt = excluded.system_prompt,
          output_schema_hint = excluded.output_schema_hint,
          max_output_tokens = excluded.max_output_tokens,
          active = 1,
          updated_at = excluded.updated_at
      `,
      [
        id,
        template.role,
        template.template_name,
        template.version,
        template.system_prompt,
        template.output_schema_hint,
        template.max_output_tokens,
        timestamp,
        timestamp,
      ],
    );
  }
}

export function listPromptTemplates(
  db: Database,
  role?: string,
): PromptTemplateRecord[] {
  const rows = role
    ? queryAll<PromptRegistryRow>(
        db,
        `
          SELECT
            id,
            role,
            template_name,
            version,
            system_prompt,
            output_schema_hint,
            max_output_tokens,
            active,
            created_at,
            updated_at
          FROM prompt_registry
          WHERE role = ?
          ORDER BY role ASC, template_name ASC, updated_at DESC
        `,
        [role],
      )
    : queryAll<PromptRegistryRow>(
        db,
        `
          SELECT
            id,
            role,
            template_name,
            version,
            system_prompt,
            output_schema_hint,
            max_output_tokens,
            active,
            created_at,
            updated_at
          FROM prompt_registry
          ORDER BY role ASC, template_name ASC, updated_at DESC
        `,
      );

  return rows.map(mapPromptRow);
}

export function listOrchestrationJobs(
  db: Database,
  options?: { run_label?: string; limit?: number },
): OrchestrationJobRecord[] {
  const limit = clamp(options?.limit ?? 30, 1, 200);
  const rows =
    options?.run_label && options.run_label.trim().length > 0
      ? queryAll<OrchestrationJobRow>(
          db,
          `
            SELECT
              id,
              parent_job_id,
              run_label,
              layer,
              task_class,
              business_id,
              lane_id,
              agent_role,
              agent_id,
              priority,
              status,
              model_tier,
              model_name,
              reasoning_effort,
              max_output_tokens,
              allowed_tools_json,
              timeout_ms,
              input_token_estimate,
              output_token_count,
              estimated_cost_usd,
              latency_ms,
              retry_count,
              rate_limit_error_count,
              error_code,
              error_message,
              created_at,
              started_at,
              completed_at
            FROM orchestration_jobs
            WHERE run_label = ?
            ORDER BY created_at DESC
            LIMIT ?
          `,
          [options.run_label, limit],
        )
      : queryAll<OrchestrationJobRow>(
          db,
          `
            SELECT
              id,
              parent_job_id,
              run_label,
              layer,
              task_class,
              business_id,
              lane_id,
              agent_role,
              agent_id,
              priority,
              status,
              model_tier,
              model_name,
              reasoning_effort,
              max_output_tokens,
              allowed_tools_json,
              timeout_ms,
              input_token_estimate,
              output_token_count,
              estimated_cost_usd,
              latency_ms,
              retry_count,
              rate_limit_error_count,
              error_code,
              error_message,
              created_at,
              started_at,
              completed_at
            FROM orchestration_jobs
            ORDER BY created_at DESC
            LIMIT ?
          `,
          [limit],
        );

  return rows.map(mapJobRow);
}

export function listOrchestrationOutputs(
  db: Database,
  options?: { job_id?: string; limit?: number },
): OrchestrationOutputRecord[] {
  const limit = clamp(options?.limit ?? 30, 1, 200);
  const rows =
    options?.job_id && options.job_id.trim().length > 0
      ? queryAll<OrchestrationOutputRow>(
          db,
          `
            SELECT id, job_id, output_schema, compact_summary, output_json, created_at
            FROM orchestration_outputs
            WHERE job_id = ?
            ORDER BY created_at DESC
            LIMIT ?
          `,
          [options.job_id, limit],
        )
      : queryAll<OrchestrationOutputRow>(
          db,
          `
            SELECT id, job_id, output_schema, compact_summary, output_json, created_at
            FROM orchestration_outputs
            ORDER BY created_at DESC
            LIMIT ?
          `,
          [limit],
        );

  return rows.map(mapOutputRow);
}

export async function runLayeredOrchestration(
  db: Database,
  config: RuntimeConfig,
  request: LayeredRunInput,
): Promise<LayeredRunResult> {
  ensurePromptRegistry(db);
  const runLabel = request.run_label.trim();
  if (!runLabel) {
    throw new Error("run_label is required.");
  }
  if (request.reviewers.length === 0) {
    throw new Error("At least one reviewer task is required.");
  }

  const provider = request.options?.provider || config.orchestrationProvider;
  const queueNonUrgent = request.options?.queue_non_urgent ?? true;
  const priority = request.priority || "normal";
  const limiter = new TierConcurrencyLimiter(request.options?.reviewer_concurrency_override);

  const reviewerDispatches = request.reviewers.map((task) =>
    limiter.schedule(getTaskPolicy(task.task_class).model_tier, async () => {
      const verifiedTaskClass = ensureValidReviewerTaskClass(task.task_class);
      const simulated = simulateReviewerOutput({
        ...task,
        task_class: verifiedTaskClass,
      });
      const reviewerPromptTemplate = getReviewerTemplateName(verifiedTaskClass);

      const dispatch = await runDispatch<ReviewerOutput>(db, config, {
        parentJobId: null,
        runLabel,
        businessId: task.business_id,
        laneId: task.lane_id,
        priority,
        agentRole: "reviewer",
        agentId: task.reviewer_agent,
        taskClass: verifiedTaskClass,
        promptRole: "reviewer",
        promptTemplate: reviewerPromptTemplate,
        userPrompt: buildReviewerUserPrompt(task),
        simulatedOutput: simulated,
        outputSchemaName: "ReviewerOutput",
        compactSummaryFromOutput: (output) => output.summary,
        queueNonUrgent,
        provider,
      });

      if (dispatch.status === "completed" && dispatch.parsed_output) {
        insertReviewArtifact(db, {
          businessId: task.business_id,
          laneId: task.lane_id,
          taskClass: verifiedTaskClass,
          reviewerAgent: task.reviewer_agent,
          reviewQuestion: task.question,
          evidence: dispatch.parsed_output.findings,
          summary: dispatch.parsed_output,
          confidence: dispatch.parsed_output.confidence,
        });
        insertAgentMemory(db, {
          agentScope: `reviewer:${task.reviewer_agent}`,
          businessId: task.business_id,
          laneId: task.lane_id,
          memoryType: "reviewer_summary",
          salience: dispatch.parsed_output.verdict === "blocked" ? 0.92 : 0.72,
          summary: dispatch.parsed_output.summary,
          payload: dispatch.parsed_output as unknown as Record<string, unknown>,
          sourceRef: `orchestration_job:${dispatch.job.id}`,
        });
      }

      return dispatch;
    }),
  );

  const reviewerResults = await Promise.all(reviewerDispatches);
  const reviewerJobs = reviewerResults.map((item) => item.job);
  const reviewerOutputs = reviewerResults
    .filter((item): item is DispatchExecutionResult<ReviewerOutput> & { parsed_output: ReviewerOutput } =>
      item.status === "completed" && item.parsed_output !== null,
    )
    .map((item) => item.parsed_output);

  const ceoTasks = request.ceo_tasks && request.ceo_tasks.length > 0
    ? request.ceo_tasks
    : defaultCeoTasks(request.reviewers);
  const ceoResults: Array<DispatchExecutionResult<CeoOutput>> = [];

  for (const ceoTask of ceoTasks) {
    const businessReviewerOutputs = reviewerOutputs.filter(
      (output) =>
        request.reviewers.find(
          (reviewer) =>
            reviewer.business_id === ceoTask.business_id &&
            reviewer.lane_id === output.lane_id &&
            reviewer.task_class === output.task_class,
        ) !== undefined,
    );
    const simulated = simulateCeoOutput({
      businessId: ceoTask.business_id,
      reviewerOutputs: businessReviewerOutputs,
    });

    const dispatch = await runDispatch<CeoOutput>(db, config, {
      parentJobId: null,
      runLabel,
      businessId: ceoTask.business_id,
      laneId: null,
      priority,
      agentRole: "ceo",
      agentId: ceoTask.ceo_agent,
      taskClass: "ceo_synthesis",
      promptRole: "ceo",
      promptTemplate: "ceo_synthesis",
      userPrompt: buildCeoUserPrompt({
        businessId: ceoTask.business_id,
        question: ceoTask.question,
        reviewerSummaries: businessReviewerOutputs,
      }),
      simulatedOutput: simulated,
      outputSchemaName: "CeoOutput",
      compactSummaryFromOutput: (output) => output.summary,
      queueNonUrgent,
      provider,
    });

    if (dispatch.status === "completed" && dispatch.parsed_output) {
      insertAgentMemory(db, {
        agentScope: `ceo:${ceoTask.ceo_agent}`,
        businessId: ceoTask.business_id,
        laneId: null,
        memoryType: "ceo_synthesis",
        salience: 0.8,
        summary: dispatch.parsed_output.summary,
        payload: dispatch.parsed_output as unknown as Record<string, unknown>,
        sourceRef: `orchestration_job:${dispatch.job.id}`,
      });
    }

    ceoResults.push(dispatch);
  }

  const ceoJobs = ceoResults.map((item) => item.job);
  const ceoOutputs = ceoResults
    .filter((item): item is DispatchExecutionResult<CeoOutput> & { parsed_output: CeoOutput } =>
      item.status === "completed" && item.parsed_output !== null,
    )
    .map((item) => item.parsed_output);

  let chairmanResult: DispatchExecutionResult<ChairmanOutput> | null = null;
  if (ceoOutputs.length > 0) {
    const simulated = simulateChairmanOutput(ceoOutputs);
    chairmanResult = await runDispatch<ChairmanOutput>(db, config, {
      parentJobId: null,
      runLabel,
      businessId: null,
      laneId: "board-feed-executive-office",
      priority,
      agentRole: "chairman",
      agentId: request.chairman_task.chairman_agent,
      taskClass: "chairman_synthesis",
      promptRole: "chairman",
      promptTemplate: "chairman_synthesis",
      userPrompt: buildChairmanUserPrompt({
        question: request.chairman_task.question,
        ceoSummaries: ceoOutputs,
      }),
      simulatedOutput: simulated,
      outputSchemaName: "ChairmanOutput",
      compactSummaryFromOutput: (output) => output.summary,
      queueNonUrgent,
      provider,
    });

    if (chairmanResult.status === "completed" && chairmanResult.parsed_output) {
      insertAgentMemory(db, {
        agentScope: `chairman:${request.chairman_task.chairman_agent}`,
        businessId: null,
        laneId: "board-feed-executive-office",
        memoryType: "chairman_board_feed",
        salience: 0.9,
        summary: chairmanResult.parsed_output.summary,
        payload: chairmanResult.parsed_output as unknown as Record<string, unknown>,
        sourceRef: `orchestration_job:${chairmanResult.job.id}`,
      });
    }
  }

  const allJobs = [
    ...reviewerJobs,
    ...ceoJobs,
    ...(chairmanResult ? [chairmanResult.job] : []),
  ];
  const metrics = aggregateMetrics(allJobs);

  return {
    run_label: runLabel,
    provider,
    priority,
    reviewer_jobs: reviewerJobs,
    ceo_jobs: ceoJobs,
    chairman_job: chairmanResult ? chairmanResult.job : null,
    reviewer_outputs: reviewerOutputs,
    ceo_outputs: ceoOutputs,
    chairman_output:
      chairmanResult && chairmanResult.status === "completed"
        ? chairmanResult.parsed_output
        : null,
    metrics,
  };
}
