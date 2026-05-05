import crypto from "node:crypto";
import type { Database } from "sql.js";
import type { AuthorityLevel } from "./config.js";
import { defaultOwnerForBusiness, normalizeOwnerLabel } from "./ceoIdentity.js";
import { queryAll } from "./db.js";

export type ToolStatus = "connected" | "missing" | "planned";
export type LaneStatus = "provisional" | "live" | "degraded" | "blocked";
export type FinalVerdict = "keep" | "revise" | "rollback" | "kill";
export type ExpectedDirection = "increase" | "decrease" | "hold";

export interface BusinessRecord {
  id: string;
  name: string;
  type: string;
  current_objective: string;
  primary_kpi: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface RunRecord {
  id: string;
  run_type: string;
  business_id: string | null;
  status: string;
  external_ref: string | null;
  review_required: boolean;
  notes: string;
  started_at: string;
  completed_at: string | null;
}

export interface DecisionRecord {
  id: string;
  business_id: string | null;
  title: string;
  summary: string;
  authority_level: AuthorityLevel;
  status: string;
  review_required: boolean;
  rationale: string;
  created_at: string;
}

export interface ToolRecord {
  id: string;
  tool_name: string;
  category: string;
  business_id: string | null;
  status: ToolStatus;
  last_verified_at: string | null;
  verification_staleness_days: number;
  last_verification_source: "manual" | "system" | "inferred";
  last_verified_by: string | null;
  notes: string;
}

export interface ReportRecord {
  id: string;
  report_type: string;
  content: string;
  generated_at: string;
}

export interface DelegationBoundaryCheckRecord {
  id: string;
  checked_at: string;
  project_ref: string;
  function_slug: string;
  function_status: string;
  function_version: number | null;
  verify_jwt: boolean | null;
  remote_updated_at: string | null;
  local_source_path: string;
  local_source_present: boolean;
  local_source_sha256: string | null;
  local_source_mtime: string | null;
  local_source_fresh: boolean;
  contract_note_path: string;
  contract_note_present: boolean;
  contract_note_sha256: string | null;
  contract_note_mtime: string | null;
  contract_note_current: boolean;
  refreshed_source: boolean;
  drift_suspected: boolean;
  notes: string;
}

export type DelegationConfirmationStatus =
  | "confirmed_good"
  | "confirmed_waiting"
  | "confirmed_failed";

export interface DelegationConfirmationRecord {
  id: string;
  external_ref: string;
  job_id: number;
  ceo_id: string | null;
  remote_status: string;
  lineage: string;
  confirmation_status: DelegationConfirmationStatus;
  actor: string;
  note: string;
  created_at: string;
}

export interface OutcomeReviewRecord {
  id: string;
  business_id: string | null;
  linked_runtime_ref: string;
  change_under_review: string;
  intended_business_outcome: string;
  primary_metric: string;
  baseline_value: number;
  observed_value: number;
  comparison_window: string;
  owner: string;
  expected_direction: ExpectedDirection;
  minimum_meaningful_delta: number;
  risk_trust_compliance_notes: string;
  final_verdict: FinalVerdict;
  created_at: string;
  reviewed_at: string;
}

export interface LaneAccessContractRecord {
  lane_id: string;
  business_id: string | null;
  owner: string;
  source_of_truth: string;
  execution_surface: string;
  verification_path: string;
  escalation_path: string;
  required_tools: string[];
  optional_tools: string[];
  status: LaneStatus;
  status_note: string;
  last_verified_at: string | null;
  verification_staleness_days: number;
  last_verification_source: "manual" | "system" | "inferred";
  last_verified_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PendingOutcomeReviewRecord {
  source_type: "run" | "decision";
  source_id: string;
  business_id: string | null;
  runtime_ref: string;
  label: string;
  required_reason: string;
}

export interface ReviewDebtRecord {
  id: string;
  linked_runtime_ref: string;
  source_type: "run" | "decision";
  source_tool: string;
  source_id: string;
  business_id: string | null;
  owner: string;
  change_under_review: string;
  intended_business_outcome: string;
  primary_metric: string;
  expected_direction: ExpectedDirection;
  minimum_meaningful_delta: number;
  comparison_window: string | null;
  risk_trust_compliance_notes: string | null;
  status: "pending_review" | "ready_for_review" | "completed";
  metadata_complete: boolean;
  incomplete_reason: string | null;
  backfilled: boolean;
  created_at: string;
  ready_at: string | null;
  completed_at: string | null;
}

export interface ReviewDebtSummary {
  totalOpen: number;
  pending: number;
  ready: number;
  completed: number;
  incomplete: number;
  backfilled: number;
  byBusiness: Array<{ businessId: string | null; total: number; pending: number; ready: number }>;
  byOwner: Array<{ owner: string; total: number; pending: number; ready: number }>;
  bySourceType: Array<{ sourceType: "run" | "decision"; total: number; pending: number; ready: number }>;
  byAgeBucket: Array<{ bucket: "0-2d" | "3-7d" | "8d+"; total: number; pending: number; ready: number }>;
  oldestOpen: ReviewDebtRecord | null;
  oldestReady: ReviewDebtRecord | null;
  veryOldOpen: ReviewDebtRecord[];
}

interface RunRow {
  id: string;
  run_type: string;
  business_id: string | null;
  status: string;
  external_ref: string | null;
  review_required: number;
  notes: string;
  started_at: string;
  completed_at: string | null;
}

interface DecisionRow {
  id: string;
  business_id: string | null;
  title: string;
  summary: string;
  authority_level: AuthorityLevel;
  status: string;
  review_required: number;
  rationale: string;
  created_at: string;
}

interface LaneAccessContractRow {
  lane_id: string;
  business_id: string | null;
  owner: string;
  source_of_truth: string;
  execution_surface: string;
  verification_path: string;
  escalation_path: string;
  required_tools: string;
  optional_tools: string;
  status: LaneStatus;
  status_note: string;
  last_verified_at: string | null;
  verification_staleness_days: number;
  last_verification_source: "manual" | "system" | "inferred";
  last_verified_by: string | null;
  created_at: string;
  updated_at: string;
}

interface ToolRow {
  id: string;
  tool_name: string;
  category: string;
  business_id: string | null;
  status: ToolStatus;
  last_verified_at: string | null;
  verification_staleness_days: number;
  last_verification_source: "manual" | "system" | "inferred";
  last_verified_by: string | null;
  notes: string;
}

interface ReviewDebtRow {
  id: string;
  linked_runtime_ref: string;
  source_type: "run" | "decision";
  source_tool: string;
  source_id: string;
  business_id: string | null;
  owner: string;
  change_under_review: string;
  intended_business_outcome: string;
  primary_metric: string;
  expected_direction: ExpectedDirection;
  minimum_meaningful_delta: number;
  comparison_window: string | null;
  risk_trust_compliance_notes: string | null;
  status: "pending_review" | "ready_for_review" | "completed";
  metadata_complete: number;
  incomplete_reason: string | null;
  backfilled: number;
  created_at: string;
  ready_at: string | null;
  completed_at: string | null;
}

interface DelegationBoundaryCheckRow {
  id: string;
  checked_at: string;
  project_ref: string;
  function_slug: string;
  function_status: string;
  function_version: number | null;
  verify_jwt: number | null;
  remote_updated_at: string | null;
  local_source_path: string;
  local_source_present: number;
  local_source_sha256: string | null;
  local_source_mtime: string | null;
  local_source_fresh: number;
  contract_note_path: string;
  contract_note_present: number;
  contract_note_sha256: string | null;
  contract_note_mtime: string | null;
  contract_note_current: number;
  refreshed_source: number;
  drift_suspected: number;
  notes: string;
}

interface DelegationConfirmationRow {
  id: string;
  external_ref: string;
  job_id: number;
  ceo_id: string | null;
  remote_status: string;
  lineage: string;
  confirmation_status: DelegationConfirmationStatus;
  actor: string;
  note: string;
  created_at: string;
}

const seededBusinesses = [
  {
    id: "dominion",
    name: "Dominion Home Deals",
    type: "real_estate_wholesale",
    currentObjective:
      "Improve durable deal profitability while keeping founder involvement at the board level.",
    primaryKpi: "Realized gross profit",
    status: "active",
  },
  {
    id: "wrenchready",
    name: "WrenchReady",
    type: "mobile_auto_service",
    currentObjective:
      "Protect wrench time while improving profit per service day and repeat business.",
    primaryKpi: "Profit per service day",
    status: "active",
  },
] as const;

const seededTools = [
  {
    id: "local-sqlite",
    toolName: "Local SQLite State",
    category: "storage",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "Single canonical local state store for the AL kernel.",
  },
  {
    id: "kernel-cli",
    toolName: "Kernel CLI",
    category: "runtime",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "Local command surface for registry, review, and lane inspection.",
  },
  {
    id: "vault-memory",
    toolName: "Vault Memory",
    category: "memory",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "Canonical durable doctrine and memory live in adamdez/al-boreland-vault.",
  },
  {
    id: "al-chat-ui",
    toolName: "AL Chat UI",
    category: "interface",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "Dominion-hosted AL chat surface is live and aligned to the two-business model.",
  },
  {
    id: "al-mcp-server",
    toolName: "AL MCP Server",
    category: "integration",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "Desktop MCP surface exposes AL memory tooling and aligned prompt access.",
  },
  {
    id: "supabase-bridge",
    toolName: "Supabase Bridge",
    category: "integration",
    businessId: null,
    status: "connected" as ToolStatus,
    notes: "AL-owned local env authority now backs Supabase memory access and vault sync.",
  },
  {
    id: "github-access",
    toolName: "GitHub Repo Access",
    category: "integration",
    businessId: null,
    status: "planned" as ToolStatus,
    notes: "Reserved for repo attachment and recovery workflows, not yet a kernel dependency.",
  },
  {
    id: "sentinel-crm",
    toolName: "Sentinel CRM Attachment",
    category: "crm",
    businessId: "dominion",
    status: "planned" as ToolStatus,
    notes: "Sentinel exists, but the AL kernel does not yet treat it as an attached runtime contract.",
  },
  {
    id: "dominion-sourcing-data",
    toolName: "Dominion Sourcing Data",
    category: "data",
    businessId: "dominion",
    status: "planned" as ToolStatus,
    notes: "Tax scout and related sourcing data exist outside the kernel but are not yet attached cleanly.",
  },
  {
    id: "dominion-call-surface",
    toolName: "Dominion Call Surface",
    category: "operations",
    businessId: "dominion",
    status: "missing" as ToolStatus,
    notes: "No explicit, kernel-visible acquisitions call execution surface is attached yet.",
  },
  {
    id: "dominion-underwriting-workbench",
    toolName: "Dominion Underwriting Workbench",
    category: "operations",
    businessId: "dominion",
    status: "missing" as ToolStatus,
    notes: "Underwriting logic exists in doctrine, not as an attached, inspectable kernel tool.",
  },
  {
    id: "dominion-buyer-liquidity",
    toolName: "Dominion Buyer Liquidity Tracker",
    category: "operations",
    businessId: "dominion",
    status: "missing" as ToolStatus,
    notes: "Buyer and exit certainty are not yet exposed to the kernel as a live access layer.",
  },
  {
    id: "wrenchready-booking-intake",
    toolName: "WrenchReady Booking Intake",
    category: "operations",
    businessId: "wrenchready",
    status: "planned" as ToolStatus,
    notes: "WrenchReady has intake surfaces, but AL does not yet hold them as a verified runtime attachment.",
  },
  {
    id: "jobber-dispatch",
    toolName: "Jobber Dispatch",
    category: "operations",
    businessId: "wrenchready",
    status: "missing" as ToolStatus,
    notes: "Dispatch and field scheduling are not yet wired into the kernel as a live system contract.",
  },
  {
    id: "browser-vendor-bridge",
    toolName: "Browser Vendor Bridge",
    category: "operations",
    businessId: "wrenchready",
    status: "connected" as ToolStatus,
    notes:
      "Local al-bridge exposes browser_vendor_cart_review as the fallback/debug browser lane for WrenchReady signage, vendor comparison, mockup generation, screenshot capture, and cart review stopping points.",
  },
  {
    id: "browser-automation-runtime",
    toolName: "Browser Automation Runtime",
    category: "operations",
    businessId: "wrenchready",
    status: "connected" as ToolStatus,
    notes:
      "Playwright-backed local browser runtime remains connected on Dez's machine for fallback/debug browser execution when the hosted browser lane is unavailable.",
  },
  {
    id: "browserbase-hosted-browser",
    toolName: "Browserbase Hosted Browser",
    category: "operations",
    businessId: "wrenchready",
    status: "missing" as ToolStatus,
    notes:
      "Browserbase is now the preferred hosted browser substrate for browser-heavy WrenchReady flows, but the live environment is not fully configured until BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID are present.",
  },
  {
    id: "stagehand-browser-runtime",
    toolName: "Stagehand Browser Runtime",
    category: "operations",
    businessId: "wrenchready",
    status: "planned" as ToolStatus,
    notes:
      "Stagehand worker integration is wired into the AL app for hosted browser labor, but it remains non-live until Browserbase credentials and model access are available.",
  },
  {
    id: "design-mockup-generator",
    toolName: "Design Mockup Generator",
    category: "operations",
    businessId: "wrenchready",
    status: "connected" as ToolStatus,
    notes:
      "Hosted or fallback browser lanes can generate WrenchReady signage preview artifacts before vendor cart review.",
  },
  {
    id: "review-screenshot-capture",
    toolName: "Review Screenshot Capture",
    category: "operations",
    businessId: "wrenchready",
    status: "connected" as ToolStatus,
    notes:
      "Browser vendor flows can produce proof and cart screenshots for operator review before purchase approval.",
  },
  {
    id: "vendor-cart-session",
    toolName: "Vendor Cart Session",
    category: "operations",
    businessId: "wrenchready",
    status: "connected" as ToolStatus,
    notes:
      "The browser commerce worker can move a chosen signage option into a vendor cart without submitting checkout; cart session portability still depends on the active browser runtime.",
  },
  {
    id: "field-ops-verification",
    toolName: "Field Ops Verification",
    category: "operations",
    businessId: "wrenchready",
    status: "missing" as ToolStatus,
    notes: "No direct kernel-visible verification loop exists yet for route execution and field completion.",
  },
] as const;

const seededLaneContracts = [
  {
    laneId: "board-feed-executive-office",
    businessId: null,
    owner: "AL",
    sourceOfTruth: "al.sqlite plus canonical doctrine in adamdez/al-boreland-vault",
    executionSurface: "apps/al-runtime CLI plus dominionhomedeals AL chat route",
    verificationPath: "npm run status, npm run daily-brief, and delegated job status checks",
    escalationPath: "Authority level human_approval_required and board feed escalation",
    requiredTools: ["local-sqlite", "kernel-cli", "vault-memory", "al-chat-ui"],
    optionalTools: ["supabase-bridge"],
  },
  {
    laneId: "systems-automation-code",
    businessId: null,
    owner: "AL",
    sourceOfTruth: "Git repos on Desktop plus al.sqlite run and decision records",
    executionSurface: "Codex/Cowork execution surfaces and al-mcp-server",
    verificationPath: "Builds, runtime checks, and proactive post-change verification",
    escalationPath: "Escalate material runtime or authority changes to AL and the board",
    requiredTools: ["kernel-cli", "al-mcp-server", "supabase-bridge"],
    optionalTools: [],
  },
  {
    laneId: "data-bi",
    businessId: null,
    owner: "AL",
    sourceOfTruth: "Supabase memory plus future Sentinel CRM attachment",
    executionSurface: "Kernel reporting and future attached analytics surfaces",
    verificationPath: "Compare runtime reports against attached CRM and analytics once wired",
    escalationPath: "Escalate when data trust, completeness, or business attribution is weak",
    requiredTools: ["supabase-bridge", "sentinel-crm"],
    optionalTools: ["dominion-sourcing-data"],
  },
  {
    laneId: "crm-pipeline",
    businessId: "dominion",
    owner: "Jerry",
    sourceOfTruth: "Sentinel CRM lead and pipeline records",
    executionSurface: "Attached CRM routes and pipeline tools",
    verificationPath: "Pipeline counts, next actions, and follow-up state must be queryable",
    escalationPath: "Escalate stale follow-up, attribution drift, or workflow write-path risk",
    requiredTools: ["sentinel-crm"],
    optionalTools: [],
  },
  {
    laneId: "dominion-sourcing",
    businessId: "dominion",
    owner: "Jerry",
    sourceOfTruth: "Canonical sourcing universe and attached Sentinel CRM records",
    executionSurface: "Sourcing data feeds and prioritization surfaces",
    verificationPath: "Inspect source coverage, freshness, and promoted opportunity quality",
    escalationPath: "Escalate weak source quality, legal risk, or attribution failure",
    requiredTools: ["sentinel-crm", "dominion-sourcing-data"],
    optionalTools: [],
  },
  {
    laneId: "dominion-acquisitions",
    businessId: "dominion",
    owner: "Jerry",
    sourceOfTruth: "CRM pipeline plus acquisitions call and follow-up records",
    executionSurface: "Call surface and task routing",
    verificationPath: "Speed to contact, follow-up adherence, and conversion review",
    escalationPath: "Escalate spend, legal risk, low confidence, or broken seller contact flow",
    requiredTools: ["sentinel-crm", "dominion-call-surface"],
    optionalTools: [],
  },
  {
    laneId: "dominion-underwriting",
    businessId: "dominion",
    owner: "Jerry",
    sourceOfTruth: "Underwriting assumptions, comps, and deal records",
    executionSurface: "Underwriting workbench and deal review flow",
    verificationPath: "Compare assumed economics to realized disposition and profit",
    escalationPath: "Escalate weak confidence, unclear comps, or material pricing risk",
    requiredTools: ["sentinel-crm", "dominion-underwriting-workbench"],
    optionalTools: [],
  },
  {
    laneId: "dominion-disposition",
    businessId: "dominion",
    owner: "Jerry",
    sourceOfTruth: "Buyer list, buyer memory, and realized exit outcomes",
    executionSurface: "Disposition routing and buyer liquidity review",
    verificationPath: "Inspect disposition speed, realized fee, and buyer reliability",
    escalationPath: "Escalate weak buyer liquidity, trust risk, or exit economics drift",
    requiredTools: ["sentinel-crm", "dominion-buyer-liquidity"],
    optionalTools: [],
  },
  {
    laneId: "wrenchready-triage",
    businessId: "wrenchready",
    owner: "Tom",
    sourceOfTruth: "Booking and intake records for the five service lanes",
    executionSurface: "Booking intake and qualification surface",
    verificationPath: "Review fit, booking rate, and promise quality against live demand",
    escalationPath: "Escalate out-of-scope requests, trust risk, or intake bottlenecks",
    requiredTools: ["wrenchready-booking-intake"],
    optionalTools: [],
  },
  {
    laneId: "wrenchready-branding-commerce",
    businessId: "wrenchready",
    owner: "Tom",
    sourceOfTruth:
      "WrenchReady brand assets, vendor product pages, hosted or fallback browser review artifacts, and chat accountability rows",
    executionSurface:
      "Browserbase + Stagehand hosted browser worker is the preferred runtime; al-bridge browser_vendor_cart_review remains fallback/debug",
    verificationPath:
      "Hosted browser capability checks must confirm Browserbase credentials plus Stagehand model access; if the hosted path is blocked, the fallback bridge /health must expose browser cart capabilities and a live signage/cart run must still reach a proof plus cart screenshot",
    escalationPath:
      "Escalate to AL and Dez if the hosted browser lane is unavailable without an acceptable fallback, or if browser automation, vendor navigation, design mockup generation, screenshot capture, or cart review fail before checkout",
    requiredTools: [
      "browser-automation-runtime",
      "design-mockup-generator",
      "review-screenshot-capture",
      "vendor-cart-session",
    ],
    optionalTools: [
      "browserbase-hosted-browser",
      "stagehand-browser-runtime",
      "browser-vendor-bridge",
      "al-chat-ui",
    ],
  },
  {
    laneId: "wrenchready-dispatch-field-ops",
    businessId: "wrenchready",
    owner: "Tom",
    sourceOfTruth: "Schedule, dispatch state, and completed field work records",
    executionSurface: "Dispatch board and field execution tooling",
    verificationPath: "Check route quality, on-time completion, and post-job verification",
    escalationPath: "Escalate route breakage, quality issues, trust risk, or overloaded capacity",
    requiredTools: ["jobber-dispatch", "field-ops-verification"],
    optionalTools: [],
  },
] as const;

function now(): string {
  return new Date().toISOString();
}

function toBoolean(value: number | string | boolean | null | undefined): boolean {
  return value === true || value === 1 || value === "1";
}

function parseJsonArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function defaultToolVerificationStalenessDays(toolId: string): number {
  if (toolId === "local-sqlite" || toolId === "kernel-cli" || toolId === "vault-memory") {
    return 7;
  }

  return 3;
}

function defaultLaneVerificationStalenessDays(laneId: string): number {
  if (
    laneId === "board-feed-executive-office" ||
    laneId === "systems-automation-code" ||
    laneId === "data-bi"
  ) {
    return 3;
  }

  return 2;
}

function mapRun(row: RunRow): RunRecord {
  return {
    ...row,
    review_required: toBoolean(row.review_required),
  };
}

function mapDecision(row: DecisionRow): DecisionRecord {
  return {
    ...row,
    review_required: toBoolean(row.review_required),
  };
}

function mapTool(row: ToolRow): ToolRecord {
  return row;
}

function mapLane(row: LaneAccessContractRow): LaneAccessContractRecord {
  return {
    ...row,
    owner: normalizeOwnerLabel(row.owner, row.business_id),
    required_tools: parseJsonArray(row.required_tools),
    optional_tools: parseJsonArray(row.optional_tools),
  };
}

function mapReviewDebt(row: ReviewDebtRow): ReviewDebtRecord {
  return {
    ...row,
    owner: normalizeOwnerLabel(row.owner, row.business_id),
    metadata_complete: toBoolean(row.metadata_complete),
    backfilled: toBoolean(row.backfilled),
  };
}

function mapDelegationBoundaryCheck(
  row: DelegationBoundaryCheckRow,
): DelegationBoundaryCheckRecord {
  return {
    ...row,
    verify_jwt:
      row.verify_jwt === null || row.verify_jwt === undefined
        ? null
        : toBoolean(row.verify_jwt),
    local_source_present: toBoolean(row.local_source_present),
    local_source_fresh: toBoolean(row.local_source_fresh),
    contract_note_present: toBoolean(row.contract_note_present),
    contract_note_current: toBoolean(row.contract_note_current),
    refreshed_source: toBoolean(row.refreshed_source),
    drift_suspected: toBoolean(row.drift_suspected),
  };
}

function mapDelegationConfirmation(
  row: DelegationConfirmationRow,
): DelegationConfirmationRecord {
  return row;
}

function upsertBusiness(db: Database, input: {
  id: string;
  name: string;
  type: string;
  currentObjective: string;
  primaryKpi: string;
  status: string;
  timestamp: string;
}): void {
  db.run(
    `
      INSERT INTO businesses (
        id, name, type, current_objective, primary_kpi, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        type = excluded.type,
        current_objective = excluded.current_objective,
        primary_kpi = excluded.primary_kpi,
        status = excluded.status,
        updated_at = excluded.updated_at
    `,
    [
      input.id,
      input.name,
      input.type,
      input.currentObjective,
      input.primaryKpi,
      input.status,
      input.timestamp,
      input.timestamp,
    ],
  );
}

function upsertTool(db: Database, input: {
  id: string;
  toolName: string;
  category: string;
  businessId: string | null;
  status: ToolStatus;
  lastVerifiedAt: string | null;
  verificationStalenessDays: number;
  lastVerificationSource: "manual" | "system" | "inferred";
  lastVerifiedBy: string | null;
  notes: string;
}): void {
  db.run(
    `
      INSERT INTO tools (
        id, tool_name, category, business_id, status, last_verified_at, verification_staleness_days, last_verification_source, last_verified_by, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        tool_name = excluded.tool_name,
        category = excluded.category,
        business_id = excluded.business_id,
        status = excluded.status,
        last_verified_at = COALESCE(tools.last_verified_at, excluded.last_verified_at),
        verification_staleness_days = excluded.verification_staleness_days,
        last_verification_source = COALESCE(tools.last_verification_source, excluded.last_verification_source),
        last_verified_by = COALESCE(tools.last_verified_by, excluded.last_verified_by),
        notes = excluded.notes
    `,
    [
      input.id,
      input.toolName,
      input.category,
      input.businessId,
      input.status,
      input.lastVerifiedAt,
      input.verificationStalenessDays,
      input.lastVerificationSource,
      input.lastVerifiedBy,
      input.notes,
    ],
  );
}

function upsertLaneContract(db: Database, input: {
  laneId: string;
  businessId: string | null;
  owner: string;
  sourceOfTruth: string;
  executionSurface: string;
  verificationPath: string;
  escalationPath: string;
  requiredTools: readonly string[];
  optionalTools: readonly string[];
  lastVerifiedAt: string | null;
  verificationStalenessDays: number;
  lastVerificationSource: "manual" | "system" | "inferred";
  lastVerifiedBy: string | null;
  timestamp: string;
}): void {
  db.run(
    `
      INSERT INTO lane_access_contracts (
        lane_id,
        business_id,
        owner,
        source_of_truth,
        execution_surface,
        verification_path,
        escalation_path,
        required_tools,
        optional_tools,
        status,
        status_note,
        last_verified_at,
        verification_staleness_days,
        last_verification_source,
        last_verified_by,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(lane_id) DO UPDATE SET
        business_id = excluded.business_id,
        owner = excluded.owner,
        source_of_truth = excluded.source_of_truth,
        execution_surface = excluded.execution_surface,
        verification_path = excluded.verification_path,
        escalation_path = excluded.escalation_path,
        required_tools = excluded.required_tools,
        optional_tools = excluded.optional_tools,
        last_verified_at = COALESCE(lane_access_contracts.last_verified_at, excluded.last_verified_at),
        verification_staleness_days = excluded.verification_staleness_days,
        last_verification_source = COALESCE(lane_access_contracts.last_verification_source, excluded.last_verification_source),
        last_verified_by = COALESCE(lane_access_contracts.last_verified_by, excluded.last_verified_by),
        updated_at = excluded.updated_at
    `,
    [
      input.laneId,
      input.businessId,
      normalizeOwnerLabel(input.owner, input.businessId),
      input.sourceOfTruth,
      input.executionSurface,
      input.verificationPath,
      input.escalationPath,
      JSON.stringify(input.requiredTools),
      JSON.stringify(input.optionalTools),
      "provisional",
      "Seeded contract awaiting verification.",
      input.lastVerifiedAt,
      input.verificationStalenessDays,
      input.lastVerificationSource,
      input.lastVerifiedBy,
      input.timestamp,
      input.timestamp,
    ],
  );
}

export function seedCoreData(db: Database): void {
  const timestamp = now();

  for (const business of seededBusinesses) {
    upsertBusiness(db, {
      ...business,
      timestamp,
    });
  }

  for (const tool of seededTools) {
    upsertTool(db, {
      ...tool,
      lastVerifiedAt: tool.status === "connected" ? timestamp : null,
      verificationStalenessDays: defaultToolVerificationStalenessDays(tool.id),
      lastVerificationSource: "system",
      lastVerifiedBy: "seed",
    });
  }

  for (const lane of seededLaneContracts) {
    upsertLaneContract(db, {
      ...lane,
      lastVerifiedAt: timestamp,
      verificationStalenessDays: defaultLaneVerificationStalenessDays(lane.laneId),
      lastVerificationSource: "system",
      lastVerifiedBy: "seed",
      timestamp,
    });
  }

  refreshLaneAccessContracts(db);
}

export function listBusinesses(db: Database): BusinessRecord[] {
  return queryAll<BusinessRecord>(
    db,
    `
      SELECT id, name, type, current_objective, primary_kpi, status, created_at, updated_at
      FROM businesses
      ORDER BY name ASC
    `,
  );
}

export function getBusinessById(db: Database, id: string): BusinessRecord | null {
  const rows = queryAll<BusinessRecord>(
    db,
    `
      SELECT id, name, type, current_objective, primary_kpi, status, created_at, updated_at
      FROM businesses
      WHERE id = ?
      LIMIT 1
    `,
    [id],
  );

  return rows[0] || null;
}

export function listRuns(db: Database, limit = 10): RunRecord[] {
  return queryAll<RunRow>(
    db,
    `
      SELECT id, run_type, business_id, status, external_ref, review_required, notes, started_at, completed_at
      FROM runs
      ORDER BY started_at DESC
      LIMIT ?
    `,
    [limit],
  ).map(mapRun);
}

export function getRunById(db: Database, id: string): RunRecord | null {
  const rows = queryAll<RunRow>(
    db,
    `
      SELECT id, run_type, business_id, status, external_ref, review_required, notes, started_at, completed_at
      FROM runs
      WHERE id = ?
      LIMIT 1
    `,
    [id],
  ).map(mapRun);

  return rows[0] || null;
}

export function getRunByExternalRef(db: Database, externalRef: string): RunRecord | null {
  const rows = queryAll<RunRow>(
    db,
    `
      SELECT id, run_type, business_id, status, external_ref, review_required, notes, started_at, completed_at
      FROM runs
      WHERE external_ref = ?
      LIMIT 1
    `,
    [externalRef],
  ).map(mapRun);

  return rows[0] || null;
}

export function createRun(
  db: Database,
  input: {
    runType: string;
    businessId?: string | null;
    status?: string;
    externalRef?: string | null;
    notes?: string;
    startedAt?: string;
    completedAt?: string | null;
    reviewRequired?: boolean;
    reviewDebt?: {
      intendedBusinessOutcome: string;
      primaryMetric: string;
      expectedDirection: ExpectedDirection;
      minimumMeaningfulDelta: number;
      sourceTool?: string;
      comparisonWindow?: string | null;
      riskTrustComplianceNotes?: string | null;
      owner?: string;
      changeUnderReview?: string;
      metadataComplete?: boolean;
      incompleteReason?: string | null;
      backfilled?: boolean;
    };
  },
): RunRecord {
  const timestamp = input.startedAt || now();
  const record: RunRecord = {
    id: crypto.randomUUID(),
    run_type: input.runType,
    business_id: input.businessId || null,
    status: input.status || "open",
    external_ref: input.externalRef || null,
    review_required: input.reviewRequired ?? false,
    notes: input.notes || "",
    started_at: timestamp,
    completed_at: input.completedAt || (input.status === "completed" ? timestamp : null),
  };

  db.run(
    `
      INSERT INTO runs (
        id, run_type, business_id, status, external_ref, review_required, notes, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.run_type,
      record.business_id,
      record.status,
      record.external_ref,
      record.review_required ? 1 : 0,
      record.notes,
      record.started_at,
      record.completed_at,
    ],
  );

  if (record.review_required && input.reviewDebt) {
    createReviewDebtInternal(db, {
      linkedRuntimeRef: `kernel:run:${record.id}`,
      sourceType: "run",
      sourceId: record.id,
      businessId: record.business_id,
      owner: input.reviewDebt.owner || defaultReviewDebtOwner(record.business_id),
      changeUnderReview:
        input.reviewDebt.changeUnderReview || `${record.run_type} run`,
      intendedBusinessOutcome: input.reviewDebt.intendedBusinessOutcome,
      primaryMetric: input.reviewDebt.primaryMetric,
      expectedDirection: input.reviewDebt.expectedDirection,
      minimumMeaningfulDelta: input.reviewDebt.minimumMeaningfulDelta,
      sourceTool: input.reviewDebt.sourceTool || "kernel_cli",
      comparisonWindow: input.reviewDebt.comparisonWindow ?? null,
      riskTrustComplianceNotes: input.reviewDebt.riskTrustComplianceNotes ?? null,
      metadataComplete: input.reviewDebt.metadataComplete,
      incompleteReason: input.reviewDebt.incompleteReason,
      backfilled: input.reviewDebt.backfilled,
      status:
        record.status === "completed" || record.status === "cancelled"
          ? "ready_for_review"
          : "pending_review",
      createdAt: record.started_at,
      readyAt:
        record.status === "completed" || record.status === "cancelled"
          ? record.completed_at || record.started_at
          : null,
    });
  }

  return record;
}

export function updateRun(
  db: Database,
  input: {
    id: string;
    status?: string;
    notes?: string;
    reviewRequired?: boolean;
    completedAt?: string | null;
  },
): RunRecord {
  const existing = getRunById(db, input.id);
  if (!existing) {
    throw new Error(`Run "${input.id}" not found.`);
  }

  const nextStatus = input.status ?? existing.status;
  const nextNotes = input.notes ?? existing.notes;
  const nextReviewRequired = input.reviewRequired ?? existing.review_required;
  const nextCompletedAt =
    input.completedAt !== undefined
      ? input.completedAt
      : nextStatus === "completed" && !existing.completed_at
        ? now()
        : existing.completed_at;

  db.run(
    `
      UPDATE runs
      SET status = ?, notes = ?, review_required = ?, completed_at = ?
      WHERE id = ?
    `,
    [nextStatus, nextNotes, nextReviewRequired ? 1 : 0, nextCompletedAt, input.id],
  );

  if (nextReviewRequired) {
    db.run(
      `
        UPDATE review_debts
        SET status = ?, ready_at = ?
        WHERE linked_runtime_ref = ?
          AND status != 'completed'
      `,
      [
        nextStatus === "completed" || nextStatus === "cancelled"
          ? "ready_for_review"
          : "pending_review",
        nextStatus === "completed" || nextStatus === "cancelled"
          ? nextCompletedAt || now()
          : null,
        `kernel:run:${input.id}`,
      ],
    );
  }

  return {
    ...existing,
    status: nextStatus,
    notes: nextNotes,
    review_required: nextReviewRequired,
    completed_at: nextCompletedAt,
  };
}

export function listDecisions(db: Database, onlyOpen = false): DecisionRecord[] {
  const whereClause = onlyOpen ? "WHERE status = 'open'" : "";

  return queryAll<DecisionRow>(
    db,
    `
      SELECT id, business_id, title, summary, authority_level, status, review_required, rationale, created_at
      FROM decisions
      ${whereClause}
      ORDER BY created_at DESC
    `,
  ).map(mapDecision);
}

export function getDecisionById(db: Database, id: string): DecisionRecord | null {
  const rows = queryAll<DecisionRow>(
    db,
    `
      SELECT id, business_id, title, summary, authority_level, status, review_required, rationale, created_at
      FROM decisions
      WHERE id = ?
      LIMIT 1
    `,
    [id],
  ).map(mapDecision);

  return rows[0] || null;
}

export function createDecision(
  db: Database,
  input: {
    businessId?: string | null;
    title: string;
    summary: string;
    status?: string;
    authorityLevel?: AuthorityLevel;
    rationale: string;
    reviewRequired?: boolean;
    reviewDebt?: {
      intendedBusinessOutcome: string;
      primaryMetric: string;
      expectedDirection: ExpectedDirection;
      minimumMeaningfulDelta: number;
      sourceTool?: string;
      comparisonWindow?: string | null;
      riskTrustComplianceNotes?: string | null;
      owner?: string;
      changeUnderReview?: string;
    };
  },
): DecisionRecord {
  const record: DecisionRecord = {
    id: crypto.randomUUID(),
    business_id: input.businessId || null,
    title: input.title,
    summary: input.summary,
    authority_level: input.authorityLevel || "recommend",
    status: input.status || "open",
    review_required: input.reviewRequired ?? false,
    rationale: input.rationale,
    created_at: now(),
  };

  db.run(
    `
      INSERT INTO decisions (
        id, business_id, title, summary, authority_level, status, review_required, rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.business_id,
      record.title,
      record.summary,
      record.authority_level,
      record.status,
      record.review_required ? 1 : 0,
      record.rationale,
      record.created_at,
    ],
  );

  if (record.review_required && input.reviewDebt) {
    createReviewDebtInternal(db, {
      linkedRuntimeRef: `kernel:decision:${record.id}`,
      sourceType: "decision",
      sourceId: record.id,
      businessId: record.business_id,
      owner: input.reviewDebt.owner || defaultReviewDebtOwner(record.business_id),
      changeUnderReview: input.reviewDebt.changeUnderReview || record.title,
      intendedBusinessOutcome: input.reviewDebt.intendedBusinessOutcome,
      primaryMetric: input.reviewDebt.primaryMetric,
      expectedDirection: input.reviewDebt.expectedDirection,
      minimumMeaningfulDelta: input.reviewDebt.minimumMeaningfulDelta,
      sourceTool: input.reviewDebt.sourceTool || "kernel_cli",
      comparisonWindow: input.reviewDebt.comparisonWindow ?? null,
      riskTrustComplianceNotes: input.reviewDebt.riskTrustComplianceNotes ?? null,
      status:
        record.status === "approved" || record.status === "closed"
          ? "ready_for_review"
          : "pending_review",
      createdAt: record.created_at,
      readyAt:
        record.status === "approved" || record.status === "closed"
          ? record.created_at
          : null,
    });
  }

  return record;
}

export function updateDecision(
  db: Database,
  input: {
    id: string;
    status?: string;
    summary?: string;
    rationale?: string;
  },
): DecisionRecord {
  const existing = getDecisionById(db, input.id);
  if (!existing) {
    throw new Error(`Decision "${input.id}" not found.`);
  }

  const nextStatus = input.status ?? existing.status;
  const nextSummary = input.summary ?? existing.summary;
  const nextRationale = input.rationale ?? existing.rationale;

  db.run(
    `
      UPDATE decisions
      SET status = ?, summary = ?, rationale = ?
      WHERE id = ?
    `,
    [nextStatus, nextSummary, nextRationale, input.id],
  );

  if (existing.review_required) {
    db.run(
      `
        UPDATE review_debts
        SET status = ?, ready_at = ?
        WHERE linked_runtime_ref = ?
          AND status != 'completed'
      `,
      [
        nextStatus === "approved" || nextStatus === "closed"
          ? "ready_for_review"
          : "pending_review",
        nextStatus === "approved" || nextStatus === "closed"
          ? now()
          : null,
        `kernel:decision:${input.id}`,
      ],
    );
  }

  return {
    ...existing,
    status: nextStatus,
    summary: nextSummary,
    rationale: nextRationale,
  };
}

export function listTools(db: Database): ToolRecord[] {
  return queryAll<ToolRow>(
    db,
    `
      SELECT id, tool_name, category, business_id, status, last_verified_at, verification_staleness_days, last_verification_source, last_verified_by, notes
      FROM tools
      ORDER BY category ASC, tool_name ASC
    `,
  ).map(mapTool);
}

export function listReports(db: Database, limit = 5): ReportRecord[] {
  return queryAll<ReportRecord>(
    db,
    `
      SELECT id, report_type, content, generated_at
      FROM reports
      ORDER BY generated_at DESC
      LIMIT ?
    `,
    [limit],
  );
}

export function saveReport(
  db: Database,
  input: { reportType: string; content: string },
): ReportRecord {
  const record: ReportRecord = {
    id: crypto.randomUUID(),
    report_type: input.reportType,
    content: input.content,
    generated_at: now(),
  };

  db.run(
    `
      INSERT INTO reports (id, report_type, content, generated_at)
      VALUES (?, ?, ?, ?)
    `,
    [record.id, record.report_type, record.content, record.generated_at],
  );

  return record;
}

export function recordDelegationBoundaryCheck(
  db: Database,
  input: Omit<DelegationBoundaryCheckRecord, "id">,
): DelegationBoundaryCheckRecord {
  const record: DelegationBoundaryCheckRecord = {
    id: crypto.randomUUID(),
    ...input,
  };

  db.run(
    `
      INSERT INTO delegation_boundary_checks (
        id,
        checked_at,
        project_ref,
        function_slug,
        function_status,
        function_version,
        verify_jwt,
        remote_updated_at,
        local_source_path,
        local_source_present,
        local_source_sha256,
        local_source_mtime,
        local_source_fresh,
        contract_note_path,
        contract_note_present,
        contract_note_sha256,
        contract_note_mtime,
        contract_note_current,
        refreshed_source,
        drift_suspected,
        notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.checked_at,
      record.project_ref,
      record.function_slug,
      record.function_status,
      record.function_version,
      record.verify_jwt === null ? null : record.verify_jwt ? 1 : 0,
      record.remote_updated_at,
      record.local_source_path,
      record.local_source_present ? 1 : 0,
      record.local_source_sha256,
      record.local_source_mtime,
      record.local_source_fresh ? 1 : 0,
      record.contract_note_path,
      record.contract_note_present ? 1 : 0,
      record.contract_note_sha256,
      record.contract_note_mtime,
      record.contract_note_current ? 1 : 0,
      record.refreshed_source ? 1 : 0,
      record.drift_suspected ? 1 : 0,
      record.notes,
    ],
  );

  return record;
}

export function listDelegationBoundaryChecks(
  db: Database,
  limit = 10,
): DelegationBoundaryCheckRecord[] {
  return queryAll<DelegationBoundaryCheckRow>(
    db,
    `
      SELECT
        id,
        checked_at,
        project_ref,
        function_slug,
        function_status,
        function_version,
        verify_jwt,
        remote_updated_at,
        local_source_path,
        local_source_present,
        local_source_sha256,
        local_source_mtime,
        local_source_fresh,
        contract_note_path,
        contract_note_present,
        contract_note_sha256,
        contract_note_mtime,
        contract_note_current,
        refreshed_source,
        drift_suspected,
        notes
      FROM delegation_boundary_checks
      ORDER BY checked_at DESC
      LIMIT ?
    `,
    [limit],
  ).map(mapDelegationBoundaryCheck);
}

export function getLatestDelegationBoundaryCheck(
  db: Database,
  functionSlug = "al-delegate",
): DelegationBoundaryCheckRecord | null {
  const rows = queryAll<DelegationBoundaryCheckRow>(
    db,
    `
      SELECT
        id,
        checked_at,
        project_ref,
        function_slug,
        function_status,
        function_version,
        verify_jwt,
        remote_updated_at,
        local_source_path,
        local_source_present,
        local_source_sha256,
        local_source_mtime,
        local_source_fresh,
        contract_note_path,
        contract_note_present,
        contract_note_sha256,
        contract_note_mtime,
        contract_note_current,
        refreshed_source,
        drift_suspected,
        notes
      FROM delegation_boundary_checks
      WHERE function_slug = ?
      ORDER BY checked_at DESC
      LIMIT 1
    `,
    [functionSlug],
  ).map(mapDelegationBoundaryCheck);

  return rows[0] || null;
}

export function recordDelegationConfirmation(
  db: Database,
  input: Omit<DelegationConfirmationRecord, "id" | "created_at"> & { createdAt?: string },
): DelegationConfirmationRecord {
  const record: DelegationConfirmationRecord = {
    id: crypto.randomUUID(),
    external_ref: input.external_ref,
    job_id: input.job_id,
    ceo_id: input.ceo_id,
    remote_status: input.remote_status,
    lineage: input.lineage,
    confirmation_status: input.confirmation_status,
    actor: input.actor,
    note: input.note,
    created_at: input.createdAt || now(),
  };

  db.run(
    `
      INSERT INTO delegation_confirmations (
        id,
        external_ref,
        job_id,
        ceo_id,
        remote_status,
        lineage,
        confirmation_status,
        actor,
        note,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.external_ref,
      record.job_id,
      record.ceo_id,
      record.remote_status,
      record.lineage,
      record.confirmation_status,
      record.actor,
      record.note,
      record.created_at,
    ],
  );

  return record;
}

export function listDelegationConfirmations(
  db: Database,
  input: { externalRef?: string; limit?: number } = {},
): DelegationConfirmationRecord[] {
  const { externalRef, limit = 50 } = input;
  return queryAll<DelegationConfirmationRow>(
    db,
    `
      SELECT
        id,
        external_ref,
        job_id,
        ceo_id,
        remote_status,
        lineage,
        confirmation_status,
        actor,
        note,
        created_at
      FROM delegation_confirmations
      ${externalRef ? "WHERE external_ref = ?" : ""}
      ORDER BY created_at DESC
      LIMIT ?
    `,
    externalRef ? [externalRef, limit] : [limit],
  ).map(mapDelegationConfirmation);
}

export function getLatestDelegationConfirmations(
  db: Database,
): Map<string, DelegationConfirmationRecord> {
  const confirmations = listDelegationConfirmations(db, { limit: 200 });
  const latest = new Map<string, DelegationConfirmationRecord>();

  for (const confirmation of confirmations) {
    if (!latest.has(confirmation.external_ref)) {
      latest.set(confirmation.external_ref, confirmation);
    }
  }

  return latest;
}

function defaultReviewDebtOwner(businessId: string | null): string {
  return defaultOwnerForBusiness(businessId);
}

function createReviewDebtInternal(
  db: Database,
  input: {
    linkedRuntimeRef: string;
    sourceType: "run" | "decision";
    sourceTool?: string;
    sourceId: string;
    businessId: string | null;
    owner: string;
    changeUnderReview: string;
    intendedBusinessOutcome: string;
    primaryMetric: string;
    expectedDirection: ExpectedDirection;
    minimumMeaningfulDelta: number;
    comparisonWindow?: string | null;
    riskTrustComplianceNotes?: string | null;
    status: "pending_review" | "ready_for_review" | "completed";
    metadataComplete?: boolean;
    incompleteReason?: string | null;
    backfilled?: boolean;
    createdAt?: string;
    readyAt?: string | null;
    completedAt?: string | null;
  },
): ReviewDebtRecord {
  const record: ReviewDebtRecord = {
    id: crypto.randomUUID(),
    linked_runtime_ref: input.linkedRuntimeRef,
    source_type: input.sourceType,
    source_tool: input.sourceTool || "unknown",
    source_id: input.sourceId,
    business_id: input.businessId,
    owner: normalizeOwnerLabel(input.owner, input.businessId),
    change_under_review: input.changeUnderReview,
    intended_business_outcome: input.intendedBusinessOutcome,
    primary_metric: input.primaryMetric,
    expected_direction: input.expectedDirection,
    minimum_meaningful_delta: input.minimumMeaningfulDelta,
    comparison_window: input.comparisonWindow ?? null,
    risk_trust_compliance_notes: input.riskTrustComplianceNotes ?? null,
    status: input.status,
    metadata_complete: input.metadataComplete ?? true,
    incomplete_reason: input.incompleteReason ?? null,
    backfilled: input.backfilled ?? false,
    created_at: input.createdAt || now(),
    ready_at: input.readyAt ?? null,
    completed_at: input.completedAt ?? null,
  };

  db.run(
    `
      INSERT INTO review_debts (
        id,
        linked_runtime_ref,
        source_type,
        source_tool,
        source_id,
        business_id,
        owner,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        expected_direction,
        minimum_meaningful_delta,
        comparison_window,
        risk_trust_compliance_notes,
        status,
        metadata_complete,
        incomplete_reason,
        backfilled,
        created_at,
        ready_at,
        completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(linked_runtime_ref) DO UPDATE SET
        source_tool = excluded.source_tool,
        owner = excluded.owner,
        change_under_review = excluded.change_under_review,
        intended_business_outcome = excluded.intended_business_outcome,
        primary_metric = excluded.primary_metric,
        expected_direction = excluded.expected_direction,
        minimum_meaningful_delta = excluded.minimum_meaningful_delta,
        comparison_window = excluded.comparison_window,
        risk_trust_compliance_notes = excluded.risk_trust_compliance_notes,
        status = excluded.status,
        metadata_complete = excluded.metadata_complete,
        incomplete_reason = excluded.incomplete_reason,
        backfilled = excluded.backfilled,
        ready_at = excluded.ready_at,
        completed_at = excluded.completed_at
    `,
    [
      record.id,
      record.linked_runtime_ref,
      record.source_type,
      record.source_tool,
      record.source_id,
      record.business_id,
      record.owner,
      record.change_under_review,
      record.intended_business_outcome,
      record.primary_metric,
      record.expected_direction,
      record.minimum_meaningful_delta,
      record.comparison_window,
      record.risk_trust_compliance_notes,
      record.status,
      record.metadata_complete ? 1 : 0,
      record.incomplete_reason,
      record.backfilled ? 1 : 0,
      record.created_at,
      record.ready_at,
      record.completed_at,
    ],
  );

  return queryAll<ReviewDebtRow>(
    db,
    `
      SELECT
        id,
        linked_runtime_ref,
        source_type,
        source_tool,
        source_id,
        business_id,
        owner,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        expected_direction,
        minimum_meaningful_delta,
        comparison_window,
        risk_trust_compliance_notes,
        status,
        metadata_complete,
        incomplete_reason,
        backfilled,
        created_at,
        ready_at,
        completed_at
      FROM review_debts
      WHERE linked_runtime_ref = ?
      LIMIT 1
    `,
    [input.linkedRuntimeRef],
  ).map(mapReviewDebt)[0];
}

export function upsertReviewDebt(
  db: Database,
  input: Parameters<typeof createReviewDebtInternal>[1],
): ReviewDebtRecord {
  return createReviewDebtInternal(db, input);
}

type RuntimeRefTarget =
  | { kind: "run"; id: string; businessId: string | null }
  | { kind: "decision"; id: string; businessId: string | null }
  | { kind: "business"; id: string; businessId: string }
  | { kind: "report"; id: string; businessId: null };

export function resolveRuntimeRef(db: Database, runtimeRef: string): RuntimeRefTarget {
  const match = /^kernel:(run|decision|business|report):(.+)$/.exec(runtimeRef);

  if (!match) {
    throw new Error(
      `Invalid runtime ref "${runtimeRef}". Use kernel:run:<id>, kernel:decision:<id>, kernel:business:<id>, or kernel:report:<id>.`,
    );
  }

  const [, kind, id] = match;

  switch (kind) {
    case "run": {
      const run = getRunById(db, id);
      if (!run) {
        throw new Error(`Runtime ref "${runtimeRef}" points to a missing run.`);
      }
      return { kind: "run", id, businessId: run.business_id };
    }
    case "decision": {
      const decision = getDecisionById(db, id);
      if (!decision) {
        throw new Error(`Runtime ref "${runtimeRef}" points to a missing decision.`);
      }
      return { kind: "decision", id, businessId: decision.business_id };
    }
    case "business": {
      const business = getBusinessById(db, id);
      if (!business) {
        throw new Error(`Runtime ref "${runtimeRef}" points to a missing business.`);
      }
      return { kind: "business", id, businessId: business.id };
    }
    case "report": {
      const report = queryAll<ReportRecord>(
        db,
        `
          SELECT id, report_type, content, generated_at
          FROM reports
          WHERE id = ?
          LIMIT 1
        `,
        [id],
      )[0];

      if (!report) {
        throw new Error(`Runtime ref "${runtimeRef}" points to a missing report.`);
      }

      return { kind: "report", id, businessId: null };
    }
    default:
      throw new Error(`Unsupported runtime ref kind "${kind}".`);
  }
}

export function createOutcomeReview(
  db: Database,
  input: {
    linkedRuntimeRef: string;
    changeUnderReview: string;
    intendedBusinessOutcome: string;
    primaryMetric: string;
    baselineValue: number;
    observedValue: number;
    comparisonWindow: string;
    owner: string;
    expectedDirection: ExpectedDirection;
    minimumMeaningfulDelta: number;
    riskTrustComplianceNotes: string;
    finalVerdict: FinalVerdict;
    reviewedAt?: string;
  },
): OutcomeReviewRecord {
  const target = resolveRuntimeRef(db, input.linkedRuntimeRef);
  const timestamp = now();

  const record: OutcomeReviewRecord = {
    id: crypto.randomUUID(),
    business_id: target.businessId,
    linked_runtime_ref: input.linkedRuntimeRef,
    change_under_review: input.changeUnderReview,
    intended_business_outcome: input.intendedBusinessOutcome,
    primary_metric: input.primaryMetric,
    baseline_value: input.baselineValue,
    observed_value: input.observedValue,
    comparison_window: input.comparisonWindow,
    owner: normalizeOwnerLabel(input.owner, target.businessId),
    expected_direction: input.expectedDirection,
    minimum_meaningful_delta: input.minimumMeaningfulDelta,
    risk_trust_compliance_notes: input.riskTrustComplianceNotes,
    final_verdict: input.finalVerdict,
    created_at: timestamp,
    reviewed_at: input.reviewedAt || timestamp,
  };

  db.run(
    `
      INSERT INTO outcome_reviews (
        id,
        business_id,
        linked_runtime_ref,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        baseline_value,
        observed_value,
        comparison_window,
        owner,
        expected_direction,
        minimum_meaningful_delta,
        risk_trust_compliance_notes,
        final_verdict,
        created_at,
        reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.business_id,
      record.linked_runtime_ref,
      record.change_under_review,
      record.intended_business_outcome,
      record.primary_metric,
      record.baseline_value,
      record.observed_value,
      record.comparison_window,
      record.owner,
      record.expected_direction,
      record.minimum_meaningful_delta,
      record.risk_trust_compliance_notes,
      record.final_verdict,
      record.created_at,
      record.reviewed_at,
    ],
  );

  db.run(
    `
      UPDATE review_debts
      SET status = 'completed', completed_at = ?, ready_at = COALESCE(ready_at, ?)
      WHERE linked_runtime_ref = ?
    `,
    [record.reviewed_at, record.reviewed_at, record.linked_runtime_ref],
  );

  return record;
}

export function listOutcomeReviews(db: Database, limit = 10): OutcomeReviewRecord[] {
  return queryAll<OutcomeReviewRecord>(
    db,
    `
      SELECT
        id,
        business_id,
        linked_runtime_ref,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        baseline_value,
        observed_value,
        comparison_window,
        owner,
        expected_direction,
        minimum_meaningful_delta,
        risk_trust_compliance_notes,
        final_verdict,
        created_at,
        reviewed_at
      FROM outcome_reviews
      ORDER BY reviewed_at DESC
      LIMIT ?
    `,
    [limit],
  ).map((row) => ({
    ...row,
    owner: normalizeOwnerLabel(row.owner, row.business_id),
  }));
}

export function listReviewDebts(db: Database, limit = 50): ReviewDebtRecord[] {
  return queryAll<ReviewDebtRow>(
    db,
    `
      SELECT
        id,
        linked_runtime_ref,
        source_type,
        source_tool,
        source_id,
        business_id,
        owner,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        expected_direction,
        minimum_meaningful_delta,
        comparison_window,
        risk_trust_compliance_notes,
        status,
        metadata_complete,
        incomplete_reason,
        backfilled,
        created_at,
        ready_at,
        completed_at
      FROM review_debts
      ORDER BY created_at ASC
      LIMIT ?
    `,
    [limit],
  ).map(mapReviewDebt);
}

function reviewDebtAgeBucket(
  debt: ReviewDebtRecord,
): "0-2d" | "3-7d" | "8d+" {
  const ageInDays =
    (Date.now() - new Date(debt.created_at).getTime()) / (1000 * 60 * 60 * 24);

  if (ageInDays >= 8) {
    return "8d+";
  }

  if (ageInDays >= 3) {
    return "3-7d";
  }

  return "0-2d";
}

export function summarizeReviewDebts(debts: ReviewDebtRecord[]): ReviewDebtSummary {
  const byBusiness = new Map<string, { businessId: string | null; total: number; pending: number; ready: number }>();
  const byOwner = new Map<string, { owner: string; total: number; pending: number; ready: number }>();
  const bySourceType = new Map<
    "run" | "decision",
    { sourceType: "run" | "decision"; total: number; pending: number; ready: number }
  >();
  const byAgeBucket = new Map<
    "0-2d" | "3-7d" | "8d+",
    { bucket: "0-2d" | "3-7d" | "8d+"; total: number; pending: number; ready: number }
  >();

  let totalOpen = 0;
  let pending = 0;
  let ready = 0;
  let completed = 0;
  let incomplete = 0;
  let backfilled = 0;

  const openDebts = debts
    .filter((debt) => debt.status !== "completed")
    .sort((left, right) => left.created_at.localeCompare(right.created_at));
  const readyDebts = debts
    .filter((debt) => debt.status === "ready_for_review")
    .sort((left, right) => left.created_at.localeCompare(right.created_at));
  const veryOldOpen = openDebts.filter((debt) => reviewDebtAgeBucket(debt) === "8d+");

  for (const debt of debts) {
    if (debt.status === "completed") {
      completed += 1;
    } else {
      totalOpen += 1;
    }

    if (debt.status === "pending_review") {
      pending += 1;
    }

    if (debt.status === "ready_for_review") {
      ready += 1;
    }

    if (!debt.metadata_complete) {
      incomplete += 1;
    }

    if (debt.backfilled) {
      backfilled += 1;
    }

    const businessKey = debt.business_id ?? "shared";
    const businessGroup =
      byBusiness.get(businessKey) ||
      { businessId: debt.business_id, total: 0, pending: 0, ready: 0 };
    if (debt.status !== "completed") {
      businessGroup.total += 1;
      if (debt.status === "pending_review") {
        businessGroup.pending += 1;
      }
      if (debt.status === "ready_for_review") {
        businessGroup.ready += 1;
      }
      byBusiness.set(businessKey, businessGroup);
    }

    const ownerGroup =
      byOwner.get(debt.owner) || { owner: debt.owner, total: 0, pending: 0, ready: 0 };
    if (debt.status !== "completed") {
      ownerGroup.total += 1;
      if (debt.status === "pending_review") {
        ownerGroup.pending += 1;
      }
      if (debt.status === "ready_for_review") {
        ownerGroup.ready += 1;
      }
      byOwner.set(debt.owner, ownerGroup);
    }

    const sourceGroup =
      bySourceType.get(debt.source_type) ||
      { sourceType: debt.source_type, total: 0, pending: 0, ready: 0 };
    if (debt.status !== "completed") {
      sourceGroup.total += 1;
      if (debt.status === "pending_review") {
        sourceGroup.pending += 1;
      }
      if (debt.status === "ready_for_review") {
        sourceGroup.ready += 1;
      }
      bySourceType.set(debt.source_type, sourceGroup);
    }

    const bucket = reviewDebtAgeBucket(debt);
    const ageGroup =
      byAgeBucket.get(bucket) || { bucket, total: 0, pending: 0, ready: 0 };
    if (debt.status !== "completed") {
      ageGroup.total += 1;
      if (debt.status === "pending_review") {
        ageGroup.pending += 1;
      }
      if (debt.status === "ready_for_review") {
        ageGroup.ready += 1;
      }
      byAgeBucket.set(bucket, ageGroup);
    }
  }

  return {
    totalOpen,
    pending,
    ready,
    completed,
    incomplete,
    backfilled,
    byBusiness: Array.from(byBusiness.values()).sort((left, right) => right.total - left.total),
    byOwner: Array.from(byOwner.values()).sort((left, right) => right.total - left.total),
    bySourceType: Array.from(bySourceType.values()).sort((left, right) => right.total - left.total),
    byAgeBucket: (["0-2d", "3-7d", "8d+"] as const)
      .map((bucket) => byAgeBucket.get(bucket))
      .filter((value): value is { bucket: "0-2d" | "3-7d" | "8d+"; total: number; pending: number; ready: number } => Boolean(value)),
    oldestOpen: openDebts[0] || null,
    oldestReady: readyDebts[0] || null,
    veryOldOpen,
  };
}

export function backfillMissingReviewDebts(db: Database): ReviewDebtRecord[] {
  const timestamp = now();

  const missingRuns = queryAll<{
    id: string;
    business_id: string | null;
    run_type: string;
    status: string;
    notes: string;
    started_at: string;
    completed_at: string | null;
  }>(
    db,
    `
      SELECT r.id, r.business_id, r.run_type, r.status, r.notes, r.started_at, r.completed_at
      FROM runs r
      LEFT JOIN review_debts rd
        ON rd.linked_runtime_ref = 'kernel:run:' || r.id
      LEFT JOIN outcome_reviews o
        ON o.linked_runtime_ref = 'kernel:run:' || r.id
      WHERE r.review_required = 1
        AND rd.id IS NULL
        AND o.id IS NULL
      ORDER BY r.started_at ASC
    `,
  );

  const missingDecisions = queryAll<{
    id: string;
    business_id: string | null;
    title: string;
    summary: string;
    status: string;
    created_at: string;
  }>(
    db,
    `
      SELECT d.id, d.business_id, d.title, d.summary, d.status, d.created_at
      FROM decisions d
      LEFT JOIN review_debts rd
        ON rd.linked_runtime_ref = 'kernel:decision:' || d.id
      LEFT JOIN outcome_reviews o
        ON o.linked_runtime_ref = 'kernel:decision:' || d.id
      WHERE d.review_required = 1
        AND rd.id IS NULL
        AND o.id IS NULL
      ORDER BY d.created_at ASC
    `,
  );

  const created: ReviewDebtRecord[] = [];

  for (const run of missingRuns) {
    created.push(
      createReviewDebtInternal(db, {
        linkedRuntimeRef: `kernel:run:${run.id}`,
        sourceType: "run",
        sourceTool: "kernel_backfill",
        sourceId: run.id,
        businessId: run.business_id,
        owner: defaultReviewDebtOwner(run.business_id),
        changeUnderReview: `${run.run_type} run`,
        intendedBusinessOutcome:
          run.notes.trim() || "Original review-required run predates explicit intended outcome capture.",
        primaryMetric: "unknown",
        expectedDirection: "hold",
        minimumMeaningfulDelta: 0,
        status:
          run.status === "completed" || run.status === "cancelled"
            ? "ready_for_review"
            : "pending_review",
        metadataComplete: false,
        incompleteReason: "Original artifact predates explicit review-debt metadata.",
        backfilled: true,
        createdAt: run.started_at || timestamp,
        readyAt:
          run.status === "completed" || run.status === "cancelled"
            ? run.completed_at || run.started_at || timestamp
            : null,
      }),
    );
  }

  for (const decision of missingDecisions) {
    created.push(
      createReviewDebtInternal(db, {
        linkedRuntimeRef: `kernel:decision:${decision.id}`,
        sourceType: "decision",
        sourceTool: "kernel_backfill",
        sourceId: decision.id,
        businessId: decision.business_id,
        owner: defaultReviewDebtOwner(decision.business_id),
        changeUnderReview: decision.title,
        intendedBusinessOutcome:
          decision.summary.trim() ||
          "Original review-required decision predates explicit intended outcome capture.",
        primaryMetric: "unknown",
        expectedDirection: "hold",
        minimumMeaningfulDelta: 0,
        status:
          decision.status === "approved" || decision.status === "closed"
            ? "ready_for_review"
            : "pending_review",
        metadataComplete: false,
        incompleteReason: "Original artifact predates explicit review-debt metadata.",
        backfilled: true,
        createdAt: decision.created_at || timestamp,
        readyAt:
          decision.status === "approved" || decision.status === "closed"
            ? decision.created_at || timestamp
            : null,
      }),
    );
  }

  return created;
}

export function listPendingOutcomeReviewRequirements(
  db: Database,
): PendingOutcomeReviewRecord[] {
  const explicitDebts = queryAll<ReviewDebtRow>(
    db,
    `
      SELECT
        id,
        linked_runtime_ref,
        source_type,
        source_tool,
        source_id,
        business_id,
        owner,
        change_under_review,
        intended_business_outcome,
        primary_metric,
        expected_direction,
        minimum_meaningful_delta,
        comparison_window,
        risk_trust_compliance_notes,
        status,
        metadata_complete,
        incomplete_reason,
        backfilled,
        created_at,
        ready_at,
        completed_at
      FROM review_debts
      WHERE status IN ('pending_review', 'ready_for_review')
      ORDER BY created_at ASC
    `,
  ).map(mapReviewDebt);

  const pendingRuns = queryAll<{
    id: string;
    business_id: string | null;
    run_type: string;
  }>(
    db,
    `
      SELECT r.id, r.business_id, r.run_type
      FROM runs r
      LEFT JOIN review_debts rd
        ON rd.linked_runtime_ref = 'kernel:run:' || r.id
      LEFT JOIN outcome_reviews o
        ON o.linked_runtime_ref = 'kernel:run:' || r.id
      WHERE r.review_required = 1
        AND r.status IN ('completed', 'cancelled')
        AND rd.id IS NULL
        AND o.id IS NULL
      ORDER BY r.started_at DESC
    `,
  );

  const pendingDecisions = queryAll<{
    id: string;
    business_id: string | null;
    title: string;
  }>(
    db,
    `
      SELECT d.id, d.business_id, d.title
      FROM decisions d
      LEFT JOIN review_debts rd
        ON rd.linked_runtime_ref = 'kernel:decision:' || d.id
      LEFT JOIN outcome_reviews o
        ON o.linked_runtime_ref = 'kernel:decision:' || d.id
      WHERE d.review_required = 1
        AND d.status IN ('approved', 'closed')
        AND rd.id IS NULL
        AND o.id IS NULL
      ORDER BY d.created_at DESC
    `,
  );

  return [
    ...explicitDebts.map((debt) => ({
      source_type: debt.source_type,
      source_id: debt.source_id,
      business_id: debt.business_id,
      runtime_ref: debt.linked_runtime_ref,
      label: `${debt.source_type === "run" ? "Run" : "Decision"}: ${debt.change_under_review}`,
      required_reason:
        debt.status === "ready_for_review"
          ? `Review debt is ready for review. Owner: ${debt.owner}.`
          : `Review debt is pending outcome observation. Owner: ${debt.owner}.`,
    })),
    ...pendingRuns.map((run) => ({
      source_type: "run" as const,
      source_id: run.id,
      business_id: run.business_id,
      runtime_ref: `kernel:run:${run.id}`,
      label: `Run: ${run.run_type}`,
      required_reason:
        "Completed or cancelled run was marked review-required and has no measurable outcome review in runtime.",
    })),
    ...pendingDecisions.map((decision) => ({
      source_type: "decision" as const,
      source_id: decision.id,
      business_id: decision.business_id,
      runtime_ref: `kernel:decision:${decision.id}`,
      label: `Decision: ${decision.title}`,
      required_reason:
        "Approved or closed decision was marked review-required and has no measurable outcome review in runtime.",
    })),
  ];
}

function evaluateLaneStatus(
  lane: LaneAccessContractRecord,
  toolsById: Map<string, ToolRecord>,
): { status: LaneStatus; statusNote: string } {
  const staleRequiredTools = lane.required_tools.filter((toolId) => {
    const tool = toolsById.get(toolId);
    if (!tool || tool.status !== "connected") {
      return false;
    }

    if (!tool.last_verified_at) {
      return true;
    }

    const ageInDays =
      (Date.now() - new Date(tool.last_verified_at).getTime()) / (1000 * 60 * 60 * 24);

    return ageInDays > tool.verification_staleness_days;
  });

  const laneIsStale =
    !lane.last_verified_at ||
    (Date.now() - new Date(lane.last_verified_at).getTime()) / (1000 * 60 * 60 * 24) >
      lane.verification_staleness_days;

  const freshnessWarning = [
    staleRequiredTools.length > 0
      ? `Stale required tools: ${staleRequiredTools.join(", ")}.`
      : null,
    laneIsStale
      ? `Lane verification is stale. Refresh within ${lane.verification_staleness_days} day(s).`
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  const missingFields = [
    ["source_of_truth", lane.source_of_truth],
    ["execution_surface", lane.execution_surface],
    ["verification_path", lane.verification_path],
    ["escalation_path", lane.escalation_path],
  ].filter(([, value]) => value.trim().length === 0);

  if (missingFields.length > 0) {
    return {
      status: "provisional",
      statusNote: `Missing contract fields: ${missingFields.map(([name]) => name).join(", ")}.${freshnessWarning ? ` ${freshnessWarning}` : ""}`,
    };
  }

  const missingToolRecords = lane.required_tools.filter((toolId) => !toolsById.has(toolId));
  if (missingToolRecords.length > 0) {
    return {
      status: "blocked",
      statusNote: `Required tools are not tracked in runtime: ${missingToolRecords.join(", ")}.${freshnessWarning ? ` ${freshnessWarning}` : ""}`,
    };
  }

  const missingRequiredTools = lane.required_tools.filter(
    (toolId) => toolsById.get(toolId)?.status === "missing",
  );
  if (missingRequiredTools.length > 0) {
    return {
      status: "blocked",
      statusNote: `Required tools missing: ${missingRequiredTools.join(", ")}.${freshnessWarning ? ` ${freshnessWarning}` : ""}`,
    };
  }

  const plannedRequiredTools = lane.required_tools.filter(
    (toolId) => toolsById.get(toolId)?.status === "planned",
  );
  if (plannedRequiredTools.length > 0) {
    return {
      status: "provisional",
      statusNote: `Required tools planned but not connected: ${plannedRequiredTools.join(", ")}.${freshnessWarning ? ` ${freshnessWarning}` : ""}`,
    };
  }

  if (staleRequiredTools.length > 0) {
    return {
      status: "degraded",
      statusNote: `Required tools are stale or unverified: ${staleRequiredTools.join(", ")}.`,
    };
  }

  if (laneIsStale) {
    return {
      status: "degraded",
      statusNote: `Lane verification is stale. Refresh within ${lane.verification_staleness_days} day(s).`,
    };
  }

  const degradedOptionalTools = lane.optional_tools.filter((toolId) => {
    const tool = toolsById.get(toolId);
    return !tool || tool.status !== "connected";
  });

  if (degradedOptionalTools.length > 0) {
    return {
      status: "degraded",
      statusNote: `Optional tools not fully wired: ${degradedOptionalTools.join(", ")}.`,
    };
  }

  return {
    status: "live",
    statusNote: "Minimum viable access contract verified against current tool state.",
  };
}

export function refreshLaneAccessContracts(db: Database): LaneAccessContractRecord[] {
  const toolsById = new Map(listTools(db).map((tool) => [tool.id, tool]));
  const lanes = queryAll<LaneAccessContractRow>(
    db,
    `
      SELECT
        lane_id,
        business_id,
        owner,
        source_of_truth,
        execution_surface,
        verification_path,
        escalation_path,
        required_tools,
        optional_tools,
        status,
        status_note,
        last_verified_at,
        verification_staleness_days,
        last_verification_source,
        last_verified_by,
        created_at,
        updated_at
      FROM lane_access_contracts
      ORDER BY lane_id ASC
    `,
  ).map(mapLane);

  for (const lane of lanes) {
    const evaluated = evaluateLaneStatus(lane, toolsById);
    db.run(
      `
        UPDATE lane_access_contracts
        SET status = ?, status_note = ?, updated_at = ?
        WHERE lane_id = ?
      `,
      [evaluated.status, evaluated.statusNote, now(), lane.lane_id],
    );
  }

  return queryAll<LaneAccessContractRow>(
    db,
    `
      SELECT
        lane_id,
        business_id,
        owner,
        source_of_truth,
        execution_surface,
        verification_path,
        escalation_path,
        required_tools,
        optional_tools,
        status,
        status_note,
        last_verified_at,
        verification_staleness_days,
        last_verification_source,
        last_verified_by,
        created_at,
        updated_at
      FROM lane_access_contracts
      ORDER BY lane_id ASC
    `,
  ).map(mapLane);
}

export function refreshLaneVerification(
  db: Database,
  input: {
    laneId?: string;
    group?: "core" | "dominion" | "wrenchready" | "all";
    source?: "manual" | "system" | "inferred";
    actor?: string;
  },
): LaneAccessContractRecord[] {
  const allLanes = listLaneAccessContracts(db);
  const lanes = input.laneId
    ? allLanes.filter((lane) => lane.lane_id === input.laneId)
    : input.group === "core"
      ? allLanes.filter((lane) => lane.business_id === null)
      : input.group === "dominion"
        ? allLanes.filter((lane) => lane.business_id === "dominion")
        : input.group === "wrenchready"
          ? allLanes.filter((lane) => lane.business_id === "wrenchready")
          : allLanes;

  if (input.laneId && lanes.length === 0) {
    throw new Error(`Lane "${input.laneId}" not found.`);
  }

  const timestamp = now();
  const source = input.source || "manual";
  const actor = input.actor || "cli";
  const toolsById = new Map(listTools(db).map((tool) => [tool.id, tool]));

  for (const lane of lanes) {
    db.run(
      `
        UPDATE lane_access_contracts
        SET last_verified_at = ?, last_verification_source = ?, last_verified_by = ?, updated_at = ?
        WHERE lane_id = ?
      `,
      [timestamp, source, actor, timestamp, lane.lane_id],
    );

    for (const toolId of lane.required_tools) {
      const tool = toolsById.get(toolId);
      if (!tool || tool.status !== "connected") {
        continue;
      }

      db.run(
        `
          UPDATE tools
          SET last_verified_at = ?, last_verification_source = ?, last_verified_by = ?
          WHERE id = ?
        `,
        [timestamp, source, actor, toolId],
      );
    }
  }

  return refreshLaneAccessContracts(db);
}

export function touchToolVerification(
  db: Database,
  input: {
    toolIds: string[];
    source: "manual" | "system" | "inferred";
    actor: string;
    timestamp?: string;
  },
): void {
  if (input.toolIds.length === 0) {
    return;
  }

  const timestamp = input.timestamp || now();

  for (const toolId of input.toolIds) {
    db.run(
      `
        UPDATE tools
        SET last_verified_at = ?, last_verification_source = ?, last_verified_by = ?
        WHERE id = ?
      `,
      [timestamp, input.source, input.actor, toolId],
    );
  }
}

export function setToolRuntimeState(
  db: Database,
  input: {
    toolId: string;
    status: ToolStatus;
    notes: string;
    source: "manual" | "system" | "inferred";
    actor: string;
    timestamp?: string;
  },
): void {
  const timestamp = input.timestamp || now();

  db.run(
    `
      UPDATE tools
      SET
        status = ?,
        notes = ?,
        last_verified_at = ?,
        last_verification_source = ?,
        last_verified_by = ?
      WHERE id = ?
    `,
    [
      input.status,
      input.notes,
      timestamp,
      input.source,
      input.actor,
      input.toolId,
    ],
  );
}

export function touchLaneVerification(
  db: Database,
  input: {
    laneIds: string[];
    source: "manual" | "system" | "inferred";
    actor: string;
    timestamp?: string;
  },
): void {
  if (input.laneIds.length === 0) {
    return;
  }

  const timestamp = input.timestamp || now();

  for (const laneId of input.laneIds) {
    db.run(
      `
        UPDATE lane_access_contracts
        SET last_verified_at = ?, last_verification_source = ?, last_verified_by = ?, updated_at = ?
        WHERE lane_id = ?
      `,
      [timestamp, input.source, input.actor, timestamp, laneId],
    );
  }
}

export function listLaneAccessContracts(db: Database): LaneAccessContractRecord[] {
  return refreshLaneAccessContracts(db);
}
