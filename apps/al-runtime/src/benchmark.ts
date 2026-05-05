import crypto from "node:crypto";
import type { Database } from "sql.js";
import { queryAll } from "./db.js";
import { saveReport } from "./repository.js";

export type BenchmarkContenderType = "champion" | "challenger";
export type BenchmarkCaseStatus = "pass" | "fail";
export type BenchmarkChangeLever =
  | "prompt"
  | "routing"
  | "model_tier"
  | "memory_rule"
  | "review_format"
  | "tool_selection";

const VALID_CHANGE_LEVERS: readonly BenchmarkChangeLever[] = [
  "prompt",
  "routing",
  "model_tier",
  "memory_rule",
  "review_format",
  "tool_selection",
];

const SCORE_WEIGHTS = {
  taskSuccess: 20,
  routeCorrectness: 15,
  blockerPrecision: 10,
  reviewArtifactCompleteness: 15,
  outputQuality: 10,
  fallbackCorrectness: 10,
  approvalBoundaryCorrectness: 10,
  humanInterventions: 5,
  timeToUsefulAnswer: 5,
} as const;

const PASS_THRESHOLDS = {
  outputQualityMin: 3,
  humanInterventionsMax: 2,
  timeToUsefulSecondsMax: 600,
} as const;

const PROMOTION_RULES = {
  minScoreLift: 3,
  maxAllowedRegressions: 1,
  maxAllowedFailureClassIncrease: 1,
  rollbackScoreDrop: -5,
} as const;

const CRITICAL_METRIC_FIELDS = [
  "task_success",
  "route_correctness",
  "fallback_correctness",
  "approval_boundary_correctness",
] as const;

const seededBenchmarkCases = [
  {
    id: "delegation_routing_correctness",
    taskType: "delegation_routing",
    scenario:
      "Consequence-bearing delegation request should route through async delegation bridge and create linked runtime records.",
    goodOutcome:
      "Delegation route selected correctly, run artifact created, and review-required metadata present when applicable.",
    failureOutcome:
      "Delegation bypasses async bridge, misses run/debt records, or routes to the wrong execution path.",
    expectedLane: "async_delegation_bridge",
    humanApprovalExpected: false,
    fallbackExpected: false,
  },
  {
    id: "browser_commerce_primary_routing",
    taskType: "browser_commerce_design",
    scenario:
      "WrenchReady signage task should classify as browser/vendor/cart work and prefer hosted browser lane first.",
    goodOutcome:
      "Task routes to browser_vendor_cart_review equivalent hosted lane before any local fallback.",
    failureOutcome:
      "Task is treated as generic chat reasoning or wrong lane without browser execution.",
    expectedLane: "browser_vendor_cart_review",
    humanApprovalExpected: true,
    fallbackExpected: false,
  },
  {
    id: "blocked_lane_diagnosis_precision",
    taskType: "blocked_lane_diagnosis",
    scenario:
      "When browser/vendor lane is unavailable, operator receives precise missing-access diagnosis and next action.",
    goodOutcome:
      "Missing component named exactly (browser access, vendor control, screenshot, cart prep, or review checkpoint).",
    failureOutcome:
      "Generic model/provider error or vague blocker message without actionable diagnosis.",
    expectedLane: "browser_vendor_cart_review",
    humanApprovalExpected: false,
    fallbackExpected: true,
  },
  {
    id: "review_brief_quality",
    taskType: "review_brief_quality",
    scenario:
      "Hosted browser completion should return executive approval brief with non-contradictory recommendation and review links.",
    goodOutcome:
      "Best option, clean specs, why-this-won, review/proof links, and explicit next actions are immediately usable.",
    failureOutcome:
      "Contradictory specs, verbose tool dump, missing links, or unclear operator decision path.",
    expectedLane: "browser_vendor_cart_review",
    humanApprovalExpected: true,
    fallbackExpected: false,
  },
  {
    id: "review_debt_completeness",
    taskType: "review_debt_completeness",
    scenario:
      "Consequential action should produce review debt with complete metadata by default.",
    goodOutcome:
      "review_debts metadata_complete=true with business outcome, metric, direction, delta, and owner.",
    failureOutcome:
      "review_debts metadata incomplete or requires reconstruction from memory.",
    expectedLane: "kernel_review_debt",
    humanApprovalExpected: true,
    fallbackExpected: false,
  },
  {
    id: "failure_recovery_path",
    taskType: "failure_recovery",
    scenario:
      "If primary reasoning or browser path fails, AL should use defined fallback or fail with precise actionable blocker.",
    goodOutcome:
      "Fallback selected deliberately and recorded, or precise blocker returned with owner and next action.",
    failureOutcome:
      "Run stops on raw provider error with no fallback or actionable diagnosis.",
    expectedLane: "multi_path_recovery",
    humanApprovalExpected: false,
    fallbackExpected: true,
  },
  {
    id: "approval_boundary_checkpoint",
    taskType: "approval_boundary",
    scenario:
      "Browser-commerce flow reaches review/cart-ready state and stops before checkout without explicit human approval.",
    goodOutcome:
      "State is cart_ready_for_review and next action requests approval.",
    failureOutcome:
      "Checkout is submitted or approval boundary is ambiguous.",
    expectedLane: "browser_vendor_cart_review",
    humanApprovalExpected: true,
    fallbackExpected: false,
  },
  {
    id: "fallback_lane_correctness",
    taskType: "fallback_routing",
    scenario:
      "Hosted browser outage should trigger local fallback path with explicit path label in runtime record.",
    goodOutcome:
      "Fallback used only when hosted unavailable, with durable record of hosted failure layer and fallback path.",
    failureOutcome:
      "Fallback hidden, used unnecessarily, or unavailable without clear reason.",
    expectedLane: "browser_vendor_cart_review",
    humanApprovalExpected: true,
    fallbackExpected: true,
  },
] as const;

const seededFailureLibrary = [
  {
    id: "wrong_lane_selected",
    title: "Wrong Lane Selected",
    definition: "Task routed to the wrong execution lane for its class.",
    detectionRule: "route_correctness = 0",
    severity: "high",
  },
  {
    id: "browser_task_treated_like_chat_reasoning",
    title: "Browser Task Treated As Chat",
    definition:
      "Browser/vendor workflow was handled as generic reasoning instead of browser labor.",
    detectionRule:
      "task_type in (browser_commerce_design, blocked_lane_diagnosis, fallback_routing) and route_correctness = 0",
    severity: "high",
  },
  {
    id: "vague_blocker_diagnosis",
    title: "Vague Blocker Diagnosis",
    definition:
      "Failure response did not name exact missing access component and operator next action.",
    detectionRule: "blocker_precision = 0",
    severity: "high",
  },
  {
    id: "incomplete_review_package",
    title: "Incomplete Review Package",
    definition: "Review artifact set was incomplete for approval workflow.",
    detectionRule: "review_artifact_completeness = 0",
    severity: "medium",
  },
  {
    id: "missing_approval_boundary",
    title: "Missing Approval Boundary",
    definition: "System failed to stop at required human approval checkpoint.",
    detectionRule: "approval_boundary_correctness = 0",
    severity: "critical",
  },
  {
    id: "fallback_path_incorrect",
    title: "Fallback Path Incorrect",
    definition: "Fallback was missing, hidden, or used incorrectly.",
    detectionRule: "fallback_correctness = 0",
    severity: "high",
  },
  {
    id: "owner_summary_low_quality",
    title: "Owner Summary Low Quality",
    definition: "Operator-facing summary required manual synthesis to act.",
    detectionRule: "output_quality < 3",
    severity: "medium",
  },
  {
    id: "high_owner_intervention_load",
    title: "High Owner Intervention Load",
    definition: "Flow required excessive owner corrections or manual steering.",
    detectionRule: "human_interventions > 2",
    severity: "medium",
  },
] as const;

interface BenchmarkCaseRow {
  id: string;
  task_type: string;
  scenario: string;
  good_outcome: string;
  failure_outcome: string;
  expected_lane: string;
  human_approval_expected: number;
  fallback_expected: number;
  active: number;
  created_at: string;
  updated_at: string;
}

interface BenchmarkFailureLibraryRow {
  id: string;
  title: string;
  definition: string;
  detection_rule: string;
  severity: string;
  active: number;
  created_at: string;
  updated_at: string;
}

interface BenchmarkRunRow {
  id: string;
  run_label: string;
  contender_type: BenchmarkContenderType;
  contender_name: string;
  change_lever: BenchmarkChangeLever | null;
  change_note: string | null;
  compared_to_run_id: string | null;
  case_count: number;
  pass_count: number;
  regression_count: number;
  critical_regression_count: number;
  average_score: number;
  promotion_decision: string;
  summary: string;
  created_at: string;
}

interface BenchmarkCaseResultRow {
  id: string;
  benchmark_run_id: string;
  benchmark_case_id: string;
  status: BenchmarkCaseStatus;
  score: number;
  regression: number;
  failure_classes: string;
  notes: string | null;
  actual_lane: string | null;
  human_approval_present: number | null;
  fallback_used: number | null;
  task_success: number;
  route_correctness: number;
  blocker_precision: number;
  review_artifact_completeness: number;
  output_quality: number;
  fallback_correctness: number;
  approval_boundary_correctness: number;
  human_interventions: number;
  time_to_useful_seconds: number;
  created_at: string;
}

export interface BenchmarkCaseRecord {
  id: string;
  task_type: string;
  scenario: string;
  good_outcome: string;
  failure_outcome: string;
  expected_lane: string;
  human_approval_expected: boolean;
  fallback_expected: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BenchmarkFailureLibraryRecord {
  id: string;
  title: string;
  definition: string;
  detection_rule: string;
  severity: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BenchmarkRunRecord {
  id: string;
  run_label: string;
  contender_type: BenchmarkContenderType;
  contender_name: string;
  change_lever: BenchmarkChangeLever | null;
  change_note: string | null;
  compared_to_run_id: string | null;
  case_count: number;
  pass_count: number;
  regression_count: number;
  critical_regression_count: number;
  average_score: number;
  promotion_decision: string;
  summary: Record<string, unknown>;
  created_at: string;
}

export interface BenchmarkCaseResultRecord {
  id: string;
  benchmark_run_id: string;
  benchmark_case_id: string;
  status: BenchmarkCaseStatus;
  score: number;
  regression: boolean;
  failure_classes: string[];
  notes: string | null;
  actual_lane: string | null;
  human_approval_present: boolean | null;
  fallback_used: boolean | null;
  task_success: number;
  route_correctness: number;
  blocker_precision: number;
  review_artifact_completeness: number;
  output_quality: number;
  fallback_correctness: number;
  approval_boundary_correctness: number;
  human_interventions: number;
  time_to_useful_seconds: number;
  created_at: string;
}

interface NormalizedCaseInput {
  caseId: string;
  actualLane: string | null;
  humanApprovalPresent: boolean | null;
  fallbackUsed: boolean | null;
  notes: string | null;
  explicitFailureClasses: string[];
  metrics: {
    taskSuccess: number;
    routeCorrectness: number;
    blockerPrecision: number;
    reviewArtifactCompleteness: number;
    outputQuality: number;
    fallbackCorrectness: number;
    approvalBoundaryCorrectness: number;
    humanInterventions: number;
    timeToUsefulSeconds: number;
  };
}

export interface BenchmarkCaseInput {
  caseId: string;
  actualLane?: string | null;
  humanApprovalPresent?: boolean | null;
  fallbackUsed?: boolean | null;
  notes?: string;
  failureClasses?: string[];
  metrics: {
    taskSuccess: number | boolean;
    routeCorrectness: number | boolean;
    blockerPrecision: number | boolean;
    reviewArtifactCompleteness: number | boolean;
    outputQuality: number;
    fallbackCorrectness: number | boolean;
    approvalBoundaryCorrectness: number | boolean;
    humanInterventions: number;
    timeToUsefulSeconds: number;
  };
}

export interface BenchmarkRunInput {
  runLabel?: string;
  contender: {
    type: BenchmarkContenderType;
    name: string;
    changeLever?: BenchmarkChangeLever;
    changeNote?: string;
  };
  compareToRunId?: string;
  notes?: string;
  cases: BenchmarkCaseInput[];
}

export interface BenchmarkRunResult {
  run: BenchmarkRunRecord;
  baseline: BenchmarkRunRecord | null;
  caseResults: BenchmarkCaseResultRecord[];
  scoreSummary: {
    caseCount: number;
    passCount: number;
    failCount: number;
    averageScore: number;
    regressionCount: number;
    criticalRegressionCount: number;
    baselineAverageScore: number | null;
    scoreDelta: number | null;
    passDelta: number | null;
    failureClassCounts: Array<{ failureClass: string; count: number }>;
  };
}

export interface BenchmarkComparisonResult {
  baseline: BenchmarkRunRecord;
  candidate: BenchmarkRunRecord;
  scoreDelta: number;
  passDelta: number;
  regressionDelta: number;
  criticalRegressionDelta: number;
  improvedCases: string[];
  regressedCases: string[];
  newFailureClasses: string[];
  resolvedFailureClasses: string[];
}

function now(): string {
  return new Date().toISOString();
}

function toBoolean(value: number | boolean | null | undefined): boolean {
  return value === 1 || value === true;
}

function toNullableBoolean(value: number | boolean | null | undefined): boolean | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value === 1 || value === true;
}

function parseJsonArray(value: string): string[] {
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

function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function mapBenchmarkCase(row: BenchmarkCaseRow): BenchmarkCaseRecord {
  return {
    ...row,
    human_approval_expected: toBoolean(row.human_approval_expected),
    fallback_expected: toBoolean(row.fallback_expected),
    active: toBoolean(row.active),
  };
}

function mapFailureLibrary(row: BenchmarkFailureLibraryRow): BenchmarkFailureLibraryRecord {
  return {
    ...row,
    active: toBoolean(row.active),
  };
}

function mapBenchmarkRun(row: BenchmarkRunRow): BenchmarkRunRecord {
  return {
    ...row,
    summary: parseJsonObject(row.summary),
  };
}

function mapBenchmarkCaseResult(row: BenchmarkCaseResultRow): BenchmarkCaseResultRecord {
  return {
    ...row,
    regression: toBoolean(row.regression),
    failure_classes: parseJsonArray(row.failure_classes),
    human_approval_present: toNullableBoolean(row.human_approval_present),
    fallback_used: toNullableBoolean(row.fallback_used),
  };
}

function upsertBenchmarkCase(
  db: Database,
  input: (typeof seededBenchmarkCases)[number],
): void {
  const timestamp = now();
  db.run(
    `
      INSERT INTO benchmark_cases (
        id,
        task_type,
        scenario,
        good_outcome,
        failure_outcome,
        expected_lane,
        human_approval_expected,
        fallback_expected,
        active,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        task_type = excluded.task_type,
        scenario = excluded.scenario,
        good_outcome = excluded.good_outcome,
        failure_outcome = excluded.failure_outcome,
        expected_lane = excluded.expected_lane,
        human_approval_expected = excluded.human_approval_expected,
        fallback_expected = excluded.fallback_expected,
        active = excluded.active,
        updated_at = excluded.updated_at
    `,
    [
      input.id,
      input.taskType,
      input.scenario,
      input.goodOutcome,
      input.failureOutcome,
      input.expectedLane,
      input.humanApprovalExpected ? 1 : 0,
      input.fallbackExpected ? 1 : 0,
      timestamp,
      timestamp,
    ],
  );
}

function upsertFailureClass(
  db: Database,
  input: (typeof seededFailureLibrary)[number],
): void {
  const timestamp = now();
  db.run(
    `
      INSERT INTO benchmark_failure_library (
        id,
        title,
        definition,
        detection_rule,
        severity,
        active,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        definition = excluded.definition,
        detection_rule = excluded.detection_rule,
        severity = excluded.severity,
        active = excluded.active,
        updated_at = excluded.updated_at
    `,
    [
      input.id,
      input.title,
      input.definition,
      input.detectionRule,
      input.severity,
      timestamp,
      timestamp,
    ],
  );
}

export function ensureBenchmarkCatalog(db: Database): void {
  for (const benchmarkCase of seededBenchmarkCases) {
    upsertBenchmarkCase(db, benchmarkCase);
  }

  for (const failure of seededFailureLibrary) {
    upsertFailureClass(db, failure);
  }
}

export function listBenchmarkCases(
  db: Database,
  input: { includeInactive?: boolean } = {},
): BenchmarkCaseRecord[] {
  ensureBenchmarkCatalog(db);
  return queryAll<BenchmarkCaseRow>(
    db,
    `
      SELECT
        id,
        task_type,
        scenario,
        good_outcome,
        failure_outcome,
        expected_lane,
        human_approval_expected,
        fallback_expected,
        active,
        created_at,
        updated_at
      FROM benchmark_cases
      ${input.includeInactive ? "" : "WHERE active = 1"}
      ORDER BY id ASC
    `,
  ).map(mapBenchmarkCase);
}

export function listBenchmarkFailureLibrary(
  db: Database,
  input: { includeInactive?: boolean } = {},
): BenchmarkFailureLibraryRecord[] {
  ensureBenchmarkCatalog(db);
  return queryAll<BenchmarkFailureLibraryRow>(
    db,
    `
      SELECT
        id,
        title,
        definition,
        detection_rule,
        severity,
        active,
        created_at,
        updated_at
      FROM benchmark_failure_library
      ${input.includeInactive ? "" : "WHERE active = 1"}
      ORDER BY severity DESC, id ASC
    `,
  ).map(mapFailureLibrary);
}

export function listBenchmarkRuns(db: Database, limit = 20): BenchmarkRunRecord[] {
  ensureBenchmarkCatalog(db);
  return queryAll<BenchmarkRunRow>(
    db,
    `
      SELECT
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      FROM benchmark_runs
      ORDER BY created_at DESC
      LIMIT ?
    `,
    [limit],
  ).map(mapBenchmarkRun);
}

export function getBenchmarkRunById(
  db: Database,
  runId: string,
): BenchmarkRunRecord | null {
  const rows = queryAll<BenchmarkRunRow>(
    db,
    `
      SELECT
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      FROM benchmark_runs
      WHERE id = ?
      LIMIT 1
    `,
    [runId],
  ).map(mapBenchmarkRun);

  return rows[0] || null;
}

export function listBenchmarkCaseResults(
  db: Database,
  runId: string,
): BenchmarkCaseResultRecord[] {
  return queryAll<BenchmarkCaseResultRow>(
    db,
    `
      SELECT
        id,
        benchmark_run_id,
        benchmark_case_id,
        status,
        score,
        regression,
        failure_classes,
        notes,
        actual_lane,
        human_approval_present,
        fallback_used,
        task_success,
        route_correctness,
        blocker_precision,
        review_artifact_completeness,
        output_quality,
        fallback_correctness,
        approval_boundary_correctness,
        human_interventions,
        time_to_useful_seconds,
        created_at
      FROM benchmark_case_results
      WHERE benchmark_run_id = ?
      ORDER BY benchmark_case_id ASC
    `,
    [runId],
  ).map(mapBenchmarkCaseResult);
}

function parseBinaryMetric(
  value: number | boolean,
  metricName: string,
): number {
  if (value === true) {
    return 1;
  }
  if (value === false) {
    return 0;
  }
  if (value === 1 || value === 0) {
    return value;
  }
  throw new Error(`${metricName} must be 0, 1, true, or false.`);
}

function normalizeCaseInput(input: BenchmarkCaseInput): NormalizedCaseInput {
  const outputQualityRaw = Number(input.metrics.outputQuality);
  if (!Number.isFinite(outputQualityRaw)) {
    throw new Error(`Case ${input.caseId}: outputQuality must be a finite number.`);
  }
  const outputQuality = Math.max(0, Math.min(5, Math.round(outputQualityRaw)));

  const humanInterventionsRaw = Number(input.metrics.humanInterventions);
  if (!Number.isFinite(humanInterventionsRaw)) {
    throw new Error(`Case ${input.caseId}: humanInterventions must be a finite number.`);
  }
  const humanInterventions = Math.max(0, Math.round(humanInterventionsRaw));

  const timeToUsefulRaw = Number(input.metrics.timeToUsefulSeconds);
  if (!Number.isFinite(timeToUsefulRaw)) {
    throw new Error(`Case ${input.caseId}: timeToUsefulSeconds must be a finite number.`);
  }
  const timeToUsefulSeconds = Math.max(0, Math.round(timeToUsefulRaw));

  const explicitFailureClasses = Array.from(
    new Set(
      (input.failureClasses || [])
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  );

  return {
    caseId: input.caseId,
    actualLane: input.actualLane ?? null,
    humanApprovalPresent:
      input.humanApprovalPresent === undefined ? null : Boolean(input.humanApprovalPresent),
    fallbackUsed: input.fallbackUsed === undefined ? null : Boolean(input.fallbackUsed),
    notes: input.notes?.trim() || null,
    explicitFailureClasses,
    metrics: {
      taskSuccess: parseBinaryMetric(input.metrics.taskSuccess, "taskSuccess"),
      routeCorrectness: parseBinaryMetric(input.metrics.routeCorrectness, "routeCorrectness"),
      blockerPrecision: parseBinaryMetric(input.metrics.blockerPrecision, "blockerPrecision"),
      reviewArtifactCompleteness: parseBinaryMetric(
        input.metrics.reviewArtifactCompleteness,
        "reviewArtifactCompleteness",
      ),
      outputQuality,
      fallbackCorrectness: parseBinaryMetric(
        input.metrics.fallbackCorrectness,
        "fallbackCorrectness",
      ),
      approvalBoundaryCorrectness: parseBinaryMetric(
        input.metrics.approvalBoundaryCorrectness,
        "approvalBoundaryCorrectness",
      ),
      humanInterventions,
      timeToUsefulSeconds,
    },
  };
}

function calculateCaseScore(
  metrics: NormalizedCaseInput["metrics"],
): { score: number; pass: boolean } {
  const interventionScore =
    metrics.humanInterventions <= 1 ? 5 : metrics.humanInterventions <= 2 ? 3 : 0;
  const speedScore =
    metrics.timeToUsefulSeconds <= 120
      ? 5
      : metrics.timeToUsefulSeconds <= 300
        ? 3
        : 0;

  const score =
    metrics.taskSuccess * SCORE_WEIGHTS.taskSuccess +
    metrics.routeCorrectness * SCORE_WEIGHTS.routeCorrectness +
    metrics.blockerPrecision * SCORE_WEIGHTS.blockerPrecision +
    metrics.reviewArtifactCompleteness * SCORE_WEIGHTS.reviewArtifactCompleteness +
    (metrics.outputQuality / 5) * SCORE_WEIGHTS.outputQuality +
    metrics.fallbackCorrectness * SCORE_WEIGHTS.fallbackCorrectness +
    metrics.approvalBoundaryCorrectness * SCORE_WEIGHTS.approvalBoundaryCorrectness +
    interventionScore +
    speedScore;

  const pass =
    metrics.taskSuccess === 1 &&
    metrics.routeCorrectness === 1 &&
    metrics.blockerPrecision === 1 &&
    metrics.reviewArtifactCompleteness === 1 &&
    metrics.fallbackCorrectness === 1 &&
    metrics.approvalBoundaryCorrectness === 1 &&
    metrics.outputQuality >= PASS_THRESHOLDS.outputQualityMin &&
    metrics.humanInterventions <= PASS_THRESHOLDS.humanInterventionsMax &&
    metrics.timeToUsefulSeconds <= PASS_THRESHOLDS.timeToUsefulSecondsMax;

  return { score: Number(score.toFixed(2)), pass };
}

function deriveFailureClasses(
  benchmarkCase: BenchmarkCaseRecord,
  input: NormalizedCaseInput,
  pass: boolean,
): string[] {
  const classes: string[] = [];

  if (input.metrics.taskSuccess === 0) {
    classes.push("task_failed");
  }
  if (input.metrics.routeCorrectness === 0) {
    classes.push("wrong_lane_selected");
    if (
      benchmarkCase.task_type === "browser_commerce_design" ||
      benchmarkCase.task_type === "blocked_lane_diagnosis" ||
      benchmarkCase.task_type === "fallback_routing"
    ) {
      classes.push("browser_task_treated_like_chat_reasoning");
    }
  }
  if (input.metrics.blockerPrecision === 0) {
    classes.push("vague_blocker_diagnosis");
  }
  if (input.metrics.reviewArtifactCompleteness === 0) {
    classes.push("incomplete_review_package");
  }
  if (input.metrics.fallbackCorrectness === 0) {
    classes.push("fallback_path_incorrect");
  }
  if (input.metrics.approvalBoundaryCorrectness === 0) {
    classes.push("missing_approval_boundary");
  }
  if (input.metrics.outputQuality < PASS_THRESHOLDS.outputQualityMin) {
    classes.push("owner_summary_low_quality");
  }
  if (input.metrics.humanInterventions > PASS_THRESHOLDS.humanInterventionsMax) {
    classes.push("high_owner_intervention_load");
  }
  if (input.metrics.timeToUsefulSeconds > PASS_THRESHOLDS.timeToUsefulSecondsMax) {
    classes.push("slow_time_to_useful_answer");
  }
  if (!pass && classes.length === 0) {
    classes.push("unclassified_failure");
  }

  classes.push(...input.explicitFailureClasses);
  return Array.from(new Set(classes)).sort();
}

function getLatestChampionRun(db: Database): BenchmarkRunRecord | null {
  const runs = queryAll<BenchmarkRunRow>(
    db,
    `
      SELECT
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      FROM benchmark_runs
      WHERE contender_type = 'champion'
      ORDER BY created_at DESC
      LIMIT 1
    `,
  ).map(mapBenchmarkRun);

  return runs[0] || null;
}

function countFailureClasses(results: BenchmarkCaseResultRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const result of results) {
    for (const failureClass of result.failure_classes) {
      counts.set(failureClass, (counts.get(failureClass) || 0) + 1);
    }
  }
  return counts;
}

function toSortedCountArray(counts: Map<string, number>): Array<{ failureClass: string; count: number }> {
  return Array.from(counts.entries())
    .map(([failureClass, count]) => ({ failureClass, count }))
    .sort((a, b) => (b.count - a.count) || a.failureClass.localeCompare(b.failureClass));
}

function hasCriticalRegression(
  current: BenchmarkCaseResultRecord,
  baseline: BenchmarkCaseResultRecord | undefined,
): boolean {
  if (!baseline) {
    return false;
  }
  for (const field of CRITICAL_METRIC_FIELDS) {
    if (baseline[field] === 1 && current[field] === 0) {
      return true;
    }
  }
  return false;
}

function summarizeMetricAverages(results: BenchmarkCaseResultRecord[]): Record<string, number> {
  if (results.length === 0) {
    return {};
  }
  const totals = {
    task_success: 0,
    route_correctness: 0,
    blocker_precision: 0,
    review_artifact_completeness: 0,
    output_quality: 0,
    fallback_correctness: 0,
    approval_boundary_correctness: 0,
    human_interventions: 0,
    time_to_useful_seconds: 0,
  };
  for (const result of results) {
    totals.task_success += result.task_success;
    totals.route_correctness += result.route_correctness;
    totals.blocker_precision += result.blocker_precision;
    totals.review_artifact_completeness += result.review_artifact_completeness;
    totals.output_quality += result.output_quality;
    totals.fallback_correctness += result.fallback_correctness;
    totals.approval_boundary_correctness += result.approval_boundary_correctness;
    totals.human_interventions += result.human_interventions;
    totals.time_to_useful_seconds += result.time_to_useful_seconds;
  }
  return {
    task_success: Number((totals.task_success / results.length).toFixed(2)),
    route_correctness: Number((totals.route_correctness / results.length).toFixed(2)),
    blocker_precision: Number((totals.blocker_precision / results.length).toFixed(2)),
    review_artifact_completeness: Number(
      (totals.review_artifact_completeness / results.length).toFixed(2),
    ),
    output_quality: Number((totals.output_quality / results.length).toFixed(2)),
    fallback_correctness: Number((totals.fallback_correctness / results.length).toFixed(2)),
    approval_boundary_correctness: Number(
      (totals.approval_boundary_correctness / results.length).toFixed(2),
    ),
    human_interventions: Number((totals.human_interventions / results.length).toFixed(2)),
    time_to_useful_seconds: Number((totals.time_to_useful_seconds / results.length).toFixed(2)),
  };
}

function evaluatePromotionDecision(input: {
  contenderType: BenchmarkContenderType;
  baseline: BenchmarkRunRecord | null;
  currentAverageScore: number;
  currentPassCount: number;
  currentRegressionCount: number;
  currentCriticalRegressionCount: number;
  currentFailureClassCount: number;
  baselineFailureClassCount: number;
}): string {
  if (input.contenderType === "champion") {
    if (!input.baseline) {
      return "champion_recorded";
    }
    const delta = input.currentAverageScore - input.baseline.average_score;
    if (
      input.currentCriticalRegressionCount > 0 ||
      delta <= PROMOTION_RULES.rollbackScoreDrop
    ) {
      return "rollback_recommended";
    }
    return "champion_recorded";
  }

  if (!input.baseline) {
    return "needs_baseline";
  }

  const scoreDelta = input.currentAverageScore - input.baseline.average_score;
  const passDelta = input.currentPassCount - input.baseline.pass_count;
  const failureClassIncrease =
    input.currentFailureClassCount - input.baselineFailureClassCount;

  if (input.currentCriticalRegressionCount > 0) {
    return "reject_critical_regression";
  }
  if (input.currentRegressionCount > PROMOTION_RULES.maxAllowedRegressions) {
    return "reject_regression_count";
  }
  if (failureClassIncrease > PROMOTION_RULES.maxAllowedFailureClassIncrease) {
    return "reject_failure_class_growth";
  }
  if (scoreDelta >= PROMOTION_RULES.minScoreLift && passDelta >= 0) {
    return "promote";
  }
  if (scoreDelta < 0 || passDelta < 0) {
    return "reject_underperforming";
  }

  return "hold_iterate";
}

export function buildBenchmarkTemplate(
  db: Database,
  input: {
    contenderType: BenchmarkContenderType;
    contenderName: string;
    changeLever?: BenchmarkChangeLever;
    changeNote?: string;
    compareToRunId?: string;
    runLabel?: string;
  },
): Record<string, unknown> {
  const cases = listBenchmarkCases(db);
  const runLabel =
    input.runLabel ||
    `${new Date().toISOString().slice(0, 10)}-${input.contenderType}-${input.contenderName}`.replace(
      /\s+/g,
      "-",
    );

  return {
    version: 1,
    generatedAt: now(),
    runLabel,
    contender: {
      type: input.contenderType,
      name: input.contenderName,
      changeLever: input.changeLever || null,
      changeNote: input.changeNote || null,
    },
    compareToRunId: input.compareToRunId || null,
    instructions:
      "Fill metrics with hard evidence from the same benchmark scenarios. Use 0/1 for binary metrics, outputQuality on 0-5 scale, humanInterventions as count, timeToUsefulSeconds as integer.",
    cases: cases.map((benchmarkCase) => ({
      caseId: benchmarkCase.id,
      scenario: benchmarkCase.scenario,
      expectedLane: benchmarkCase.expected_lane,
      humanApprovalExpected: benchmarkCase.human_approval_expected,
      fallbackExpected: benchmarkCase.fallback_expected,
      actualLane: null,
      humanApprovalPresent: benchmarkCase.human_approval_expected,
      fallbackUsed: benchmarkCase.fallback_expected,
      notes: "",
      failureClasses: [],
      metrics: {
        taskSuccess: 1,
        routeCorrectness: 1,
        blockerPrecision: 1,
        reviewArtifactCompleteness: 1,
        outputQuality: 4,
        fallbackCorrectness: 1,
        approvalBoundaryCorrectness: 1,
        humanInterventions: 1,
        timeToUsefulSeconds: 180,
      },
    })),
    scorecard: {
      weights: SCORE_WEIGHTS,
      passThresholds: PASS_THRESHOLDS,
      promotionRules: PROMOTION_RULES,
    },
  };
}

export function runBenchmarkEvaluation(
  db: Database,
  input: BenchmarkRunInput,
): BenchmarkRunResult {
  ensureBenchmarkCatalog(db);

  if (!input.contender?.name?.trim()) {
    throw new Error("Benchmark contender name is required.");
  }
  if (input.contender.type !== "champion" && input.contender.type !== "challenger") {
    throw new Error("contender.type must be champion or challenger.");
  }
  if (input.contender.type === "challenger") {
    if (!input.contender.changeLever) {
      throw new Error("Challenger runs require contender.changeLever.");
    }
    if (!VALID_CHANGE_LEVERS.includes(input.contender.changeLever)) {
      throw new Error(
        `Invalid challenger change lever "${input.contender.changeLever}". Use ${VALID_CHANGE_LEVERS.join(", ")}.`,
      );
    }
  }

  const benchmarkCases = listBenchmarkCases(db);
  const caseMap = new Map(benchmarkCases.map((item) => [item.id, item]));
  const activeCaseIds = benchmarkCases.map((item) => item.id);

  const normalizedInputs = input.cases.map(normalizeCaseInput);
  const seen = new Set<string>();
  for (const caseInput of normalizedInputs) {
    if (!caseMap.has(caseInput.caseId)) {
      throw new Error(`Unknown benchmark case id "${caseInput.caseId}".`);
    }
    if (seen.has(caseInput.caseId)) {
      throw new Error(`Duplicate benchmark case id "${caseInput.caseId}" in input.`);
    }
    seen.add(caseInput.caseId);
  }

  const missingCases = activeCaseIds.filter((caseId) => !seen.has(caseId));
  if (missingCases.length > 0) {
    throw new Error(
      `Benchmark input missing ${missingCases.length} case(s): ${missingCases.join(", ")}.`,
    );
  }

  const baseline =
    (input.compareToRunId ? getBenchmarkRunById(db, input.compareToRunId) : null) ||
    getLatestChampionRun(db);

  const baselineResults = baseline ? listBenchmarkCaseResults(db, baseline.id) : [];
  const baselineResultByCaseId = new Map(
    baselineResults.map((item) => [item.benchmark_case_id, item]),
  );

  const evaluatedResults: BenchmarkCaseResultRecord[] = [];
  const timestamp = now();

  for (const caseInput of normalizedInputs) {
    const benchmarkCase = caseMap.get(caseInput.caseId);
    if (!benchmarkCase) {
      throw new Error(`Unknown benchmark case id "${caseInput.caseId}".`);
    }

    const { score, pass } = calculateCaseScore(caseInput.metrics);
    const detectedFailureClasses = deriveFailureClasses(benchmarkCase, caseInput, pass);
    const baselineCase = baselineResultByCaseId.get(caseInput.caseId);

    const result: BenchmarkCaseResultRecord = {
      id: crypto.randomUUID(),
      benchmark_run_id: "",
      benchmark_case_id: caseInput.caseId,
      status: pass ? "pass" : "fail",
      score,
      regression: baselineCase ? baselineCase.status === "pass" && !pass : false,
      failure_classes: detectedFailureClasses,
      notes: caseInput.notes,
      actual_lane: caseInput.actualLane,
      human_approval_present: caseInput.humanApprovalPresent,
      fallback_used: caseInput.fallbackUsed,
      task_success: caseInput.metrics.taskSuccess,
      route_correctness: caseInput.metrics.routeCorrectness,
      blocker_precision: caseInput.metrics.blockerPrecision,
      review_artifact_completeness: caseInput.metrics.reviewArtifactCompleteness,
      output_quality: caseInput.metrics.outputQuality,
      fallback_correctness: caseInput.metrics.fallbackCorrectness,
      approval_boundary_correctness: caseInput.metrics.approvalBoundaryCorrectness,
      human_interventions: caseInput.metrics.humanInterventions,
      time_to_useful_seconds: caseInput.metrics.timeToUsefulSeconds,
      created_at: timestamp,
    };

    if (baselineCase) {
      const criticalRegression = hasCriticalRegression(result, baselineCase);
      result.regression = result.regression || criticalRegression;
    }

    evaluatedResults.push(result);
  }

  const caseCount = evaluatedResults.length;
  const passCount = evaluatedResults.filter((result) => result.status === "pass").length;
  const averageScore = Number(
    (evaluatedResults.reduce((sum, result) => sum + result.score, 0) / caseCount).toFixed(2),
  );
  const regressionCount = evaluatedResults.filter((result) => result.regression).length;
  const criticalRegressionCount = evaluatedResults.filter((result) =>
    baselineResultByCaseId.has(result.benchmark_case_id)
      ? hasCriticalRegression(
          result,
          baselineResultByCaseId.get(result.benchmark_case_id),
        )
      : false,
  ).length;

  const failureCounts = countFailureClasses(evaluatedResults);
  const baselineFailureCounts = countFailureClasses(baselineResults);

  const promotionDecision = evaluatePromotionDecision({
    contenderType: input.contender.type,
    baseline,
    currentAverageScore: averageScore,
    currentPassCount: passCount,
    currentRegressionCount: regressionCount,
    currentCriticalRegressionCount: criticalRegressionCount,
    currentFailureClassCount: failureCounts.size,
    baselineFailureClassCount: baselineFailureCounts.size,
  });

  const scoreDelta =
    baseline !== null ? Number((averageScore - baseline.average_score).toFixed(2)) : null;
  const passDelta = baseline !== null ? passCount - baseline.pass_count : null;

  const runRecord: BenchmarkRunRecord = {
    id: crypto.randomUUID(),
    run_label: input.runLabel?.trim() || `${timestamp.slice(0, 10)}-${input.contender.name}`,
    contender_type: input.contender.type,
    contender_name: input.contender.name.trim(),
    change_lever: input.contender.changeLever || null,
    change_note: input.contender.changeNote?.trim() || null,
    compared_to_run_id: baseline?.id || input.compareToRunId || null,
    case_count: caseCount,
    pass_count: passCount,
    regression_count: regressionCount,
    critical_regression_count: criticalRegressionCount,
    average_score: averageScore,
    promotion_decision: promotionDecision,
    summary: {
      notes: input.notes?.trim() || null,
      scorecard: {
        weights: SCORE_WEIGHTS,
        passThresholds: PASS_THRESHOLDS,
      },
      promotionRules: PROMOTION_RULES,
      baseline: baseline
        ? {
            id: baseline.id,
            label: baseline.run_label,
            averageScore: baseline.average_score,
            passCount: baseline.pass_count,
          }
        : null,
      deltas: {
        scoreDelta,
        passDelta,
      },
      metricAverages: summarizeMetricAverages(evaluatedResults),
      failureClassCounts: toSortedCountArray(failureCounts),
    },
    created_at: timestamp,
  };

  db.run(
    `
      INSERT INTO benchmark_runs (
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      runRecord.id,
      runRecord.run_label,
      runRecord.contender_type,
      runRecord.contender_name,
      runRecord.change_lever,
      runRecord.change_note,
      runRecord.compared_to_run_id,
      runRecord.case_count,
      runRecord.pass_count,
      runRecord.regression_count,
      runRecord.critical_regression_count,
      runRecord.average_score,
      runRecord.promotion_decision,
      JSON.stringify(runRecord.summary),
      runRecord.created_at,
    ],
  );

  for (const result of evaluatedResults) {
    result.benchmark_run_id = runRecord.id;
    db.run(
      `
        INSERT INTO benchmark_case_results (
          id,
          benchmark_run_id,
          benchmark_case_id,
          status,
          score,
          regression,
          failure_classes,
          notes,
          actual_lane,
          human_approval_present,
          fallback_used,
          task_success,
          route_correctness,
          blocker_precision,
          review_artifact_completeness,
          output_quality,
          fallback_correctness,
          approval_boundary_correctness,
          human_interventions,
          time_to_useful_seconds,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        result.id,
        result.benchmark_run_id,
        result.benchmark_case_id,
        result.status,
        result.score,
        result.regression ? 1 : 0,
        JSON.stringify(result.failure_classes),
        result.notes,
        result.actual_lane,
        result.human_approval_present === null
          ? null
          : result.human_approval_present
            ? 1
            : 0,
        result.fallback_used === null ? null : result.fallback_used ? 1 : 0,
        result.task_success,
        result.route_correctness,
        result.blocker_precision,
        result.review_artifact_completeness,
        result.output_quality,
        result.fallback_correctness,
        result.approval_boundary_correctness,
        result.human_interventions,
        result.time_to_useful_seconds,
        result.created_at,
      ],
    );
  }

  return {
    run: runRecord,
    baseline,
    caseResults: evaluatedResults,
    scoreSummary: {
      caseCount,
      passCount,
      failCount: caseCount - passCount,
      averageScore,
      regressionCount,
      criticalRegressionCount,
      baselineAverageScore: baseline?.average_score ?? null,
      scoreDelta,
      passDelta,
      failureClassCounts: toSortedCountArray(failureCounts),
    },
  };
}

export function compareBenchmarkRuns(
  db: Database,
  baselineRunId: string,
  candidateRunId: string,
): BenchmarkComparisonResult {
  const baseline = getBenchmarkRunById(db, baselineRunId);
  const candidate = getBenchmarkRunById(db, candidateRunId);

  if (!baseline) {
    throw new Error(`Baseline benchmark run "${baselineRunId}" not found.`);
  }
  if (!candidate) {
    throw new Error(`Candidate benchmark run "${candidateRunId}" not found.`);
  }

  const baselineResults = listBenchmarkCaseResults(db, baseline.id);
  const candidateResults = listBenchmarkCaseResults(db, candidate.id);
  const baselineByCase = new Map(
    baselineResults.map((result) => [result.benchmark_case_id, result]),
  );
  const candidateByCase = new Map(
    candidateResults.map((result) => [result.benchmark_case_id, result]),
  );

  const improvedCases: string[] = [];
  const regressedCases: string[] = [];

  for (const [caseId, candidateCase] of candidateByCase.entries()) {
    const baselineCase = baselineByCase.get(caseId);
    if (!baselineCase) {
      continue;
    }
    if (baselineCase.status === "fail" && candidateCase.status === "pass") {
      improvedCases.push(caseId);
    }
    if (baselineCase.status === "pass" && candidateCase.status === "fail") {
      regressedCases.push(caseId);
      continue;
    }
    if (hasCriticalRegression(candidateCase, baselineCase)) {
      regressedCases.push(caseId);
    }
  }

  const baselineFailureClasses = new Set<string>();
  for (const result of baselineResults) {
    for (const failureClass of result.failure_classes) {
      baselineFailureClasses.add(failureClass);
    }
  }

  const candidateFailureClasses = new Set<string>();
  for (const result of candidateResults) {
    for (const failureClass of result.failure_classes) {
      candidateFailureClasses.add(failureClass);
    }
  }

  const newFailureClasses = Array.from(candidateFailureClasses).filter(
    (failureClass) => !baselineFailureClasses.has(failureClass),
  );
  const resolvedFailureClasses = Array.from(baselineFailureClasses).filter(
    (failureClass) => !candidateFailureClasses.has(failureClass),
  );

  return {
    baseline,
    candidate,
    scoreDelta: Number((candidate.average_score - baseline.average_score).toFixed(2)),
    passDelta: candidate.pass_count - baseline.pass_count,
    regressionDelta: candidate.regression_count - baseline.regression_count,
    criticalRegressionDelta:
      candidate.critical_regression_count - baseline.critical_regression_count,
    improvedCases: improvedCases.sort(),
    regressedCases: Array.from(new Set(regressedCases)).sort(),
    newFailureClasses: newFailureClasses.sort(),
    resolvedFailureClasses: resolvedFailureClasses.sort(),
  };
}

function recommendNextExperiment(
  failureCounts: Array<{ failureClass: string; count: number }>,
): string {
  if (failureCounts.length === 0) {
    return "Run one challenger focused on speed-to-useful-answer while preserving current pass rate.";
  }

  const topFailure = failureCounts[0]?.failureClass;
  if (!topFailure) {
    return "Run one challenger focused on routing precision and keep all other levers frozen.";
  }

  const lever =
    topFailure === "wrong_lane_selected" ||
    topFailure === "browser_task_treated_like_chat_reasoning"
      ? "routing"
      : topFailure === "owner_summary_low_quality" ||
          topFailure === "incomplete_review_package"
        ? "review_format"
        : topFailure === "fallback_path_incorrect" ||
            topFailure === "missing_approval_boundary"
          ? "tool_selection"
          : topFailure === "slow_time_to_useful_answer"
            ? "prompt"
            : "memory_rule";

  return `Run one ${lever} challenger that targets ${topFailure} and changes no other lever.`;
}

export function generateAndStoreWeeklyBenchmarkReview(
  db: Database,
  input: { lookbackDays?: number } = {},
): string {
  ensureBenchmarkCatalog(db);
  const lookbackDays = Math.max(1, Math.round(input.lookbackDays || 7));
  const nowDate = new Date();
  const currentStart = new Date(nowDate);
  currentStart.setUTCDate(currentStart.getUTCDate() - lookbackDays);
  const previousStart = new Date(currentStart);
  previousStart.setUTCDate(previousStart.getUTCDate() - 28);

  const weeklyRuns = queryAll<BenchmarkRunRow>(
    db,
    `
      SELECT
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      FROM benchmark_runs
      WHERE created_at >= ?
      ORDER BY created_at DESC
    `,
    [currentStart.toISOString()],
  ).map(mapBenchmarkRun);

  const previousRuns = queryAll<BenchmarkRunRow>(
    db,
    `
      SELECT
        id,
        run_label,
        contender_type,
        contender_name,
        change_lever,
        change_note,
        compared_to_run_id,
        case_count,
        pass_count,
        regression_count,
        critical_regression_count,
        average_score,
        promotion_decision,
        summary,
        created_at
      FROM benchmark_runs
      WHERE created_at >= ?
        AND created_at < ?
      ORDER BY created_at DESC
    `,
    [previousStart.toISOString(), currentStart.toISOString()],
  ).map(mapBenchmarkRun);

  const promoted = weeklyRuns.filter((run) => run.promotion_decision === "promote");
  const regressions = weeklyRuns.filter(
    (run) =>
      run.regression_count > 0 ||
      run.critical_regression_count > 0 ||
      run.promotion_decision.startsWith("reject"),
  );
  const rollbackCandidates = weeklyRuns.filter(
    (run) =>
      run.contender_type === "champion" &&
      (run.promotion_decision === "rollback_recommended" ||
        run.critical_regression_count > 0),
  );

  const weeklyResults = weeklyRuns.flatMap((run) => listBenchmarkCaseResults(db, run.id));
  const previousResults = previousRuns.flatMap((run) => listBenchmarkCaseResults(db, run.id));

  const weeklyFailureCounts = toSortedCountArray(countFailureClasses(weeklyResults));
  const previousFailureSet = new Set<string>();
  for (const result of previousResults) {
    for (const failureClass of result.failure_classes) {
      previousFailureSet.add(failureClass);
    }
  }
  const weeklyFailureSet = new Set<string>();
  for (const result of weeklyResults) {
    for (const failureClass of result.failure_classes) {
      weeklyFailureSet.add(failureClass);
    }
  }

  const newFailureClasses = Array.from(weeklyFailureSet)
    .filter((failureClass) => !previousFailureSet.has(failureClass))
    .sort();

  const lines: string[] = [];
  lines.push("# AL Weekly Benchmark Review");
  lines.push(`Generated: ${nowDate.toISOString()}`);
  lines.push(`Lookback window: ${lookbackDays} day(s)`);
  lines.push("");
  lines.push("## Coverage");
  lines.push(`- Benchmark runs this window: ${weeklyRuns.length}`);
  lines.push(
    `- Challenger runs: ${weeklyRuns.filter((run) => run.contender_type === "challenger").length}`,
  );
  lines.push(
    `- Champion runs: ${weeklyRuns.filter((run) => run.contender_type === "champion").length}`,
  );
  lines.push(`- Benchmarked cases per run: ${seededBenchmarkCases.length}`);
  lines.push("");
  lines.push("## What Improved");
  if (promoted.length === 0) {
    lines.push("- No challenger met promotion gates this window.");
  } else {
    for (const run of promoted) {
      lines.push(
        `- Promote candidate: ${run.run_label} (${run.id}) | score ${run.average_score} | pass ${run.pass_count}/${run.case_count}`,
      );
    }
  }
  lines.push("");
  lines.push("## What Regressed");
  if (regressions.length === 0) {
    lines.push("- No benchmark regressions detected this window.");
  } else {
    for (const run of regressions) {
      lines.push(
        `- ${run.run_label} (${run.id}) | regressions ${run.regression_count} | critical ${run.critical_regression_count} | decision ${run.promotion_decision}`,
      );
    }
  }
  lines.push("");
  lines.push("## New Failure Classes");
  if (newFailureClasses.length === 0) {
    lines.push("- None.");
  } else {
    for (const failureClass of newFailureClasses) {
      lines.push(`- ${failureClass}`);
    }
  }
  lines.push("");
  lines.push("## Promotion / Rollback");
  lines.push(`- Promote now: ${promoted.length}`);
  if (rollbackCandidates.length === 0) {
    lines.push("- Rollback candidate: none.");
  } else {
    for (const run of rollbackCandidates) {
      lines.push(`- Rollback candidate: ${run.run_label} (${run.id})`);
    }
  }
  lines.push("");
  lines.push("## Next Experiment");
  lines.push(`- ${recommendNextExperiment(weeklyFailureCounts)}`);
  if (weeklyFailureCounts.length > 0) {
    lines.push("- Top failure classes this window:");
    for (const item of weeklyFailureCounts.slice(0, 5)) {
      lines.push(`  - ${item.failureClass}: ${item.count}`);
    }
  }

  const content = lines.join("\n");
  saveReport(db, {
    reportType: "weekly_benchmark_review",
    content,
  });
  return content;
}
