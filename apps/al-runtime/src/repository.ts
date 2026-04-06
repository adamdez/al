import crypto from "node:crypto";
import type { Database } from "sql.js";
import type { AuthorityLevel } from "./config.js";
import { queryAll } from "./db.js";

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
  rationale: string;
  created_at: string;
}

export interface ToolRecord {
  id: string;
  tool_name: string;
  category: string;
  business_id: string | null;
  status: "connected" | "missing" | "planned";
  notes: string;
}

export interface ReportRecord {
  id: string;
  report_type: string;
  content: string;
  generated_at: string;
}

const seededBusinesses = [
  {
    id: "dominion",
    name: "Dominion Home Deals",
    type: "real_estate_wholesale",
    currentObjective:
      "Establish a board-visible operating context before deeper automation.",
    primaryKpi: "Qualified opportunities to closed deals",
    status: "active",
  },
  {
    id: "wrenchready",
    name: "WrenchReady",
    type: "mobile_auto_service",
    currentObjective:
      "Establish a board-visible operating context before deeper automation.",
    primaryKpi: "Booked jobs per week",
    status: "active",
  },
] as const;

const seededTools = [
  {
    id: "local-sqlite",
    toolName: "Local SQLite State",
    category: "storage",
    businessId: null,
    status: "connected",
    notes: "Single canonical local state store for the AL Kernel.",
  },
  {
    id: "kernel-cli",
    toolName: "Kernel CLI",
    category: "runtime",
    businessId: null,
    status: "connected",
    notes: "Local command surface for init, seed, create-run, log-decision, and daily-brief.",
  },
  {
    id: "github-access",
    toolName: "GitHub Repo Access",
    category: "integration",
    businessId: null,
    status: "missing",
    notes: "Reserved for attaching the AL repo to GitHub workflows later, without moving AL identity into GitHub config.",
  },
  {
    id: "supabase-bridge",
    toolName: "Supabase Bridge",
    category: "integration",
    businessId: null,
    status: "planned",
    notes: "Deferred until the kernel needs a remote data attachment point.",
  },
] as const;

function now(): string {
  return new Date().toISOString();
}

export function seedCoreData(db: Database): void {
  const timestamp = now();

  for (const business of seededBusinesses) {
    db.run(
      `
        INSERT OR IGNORE INTO businesses (
          id, name, type, current_objective, primary_kpi, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        business.id,
        business.name,
        business.type,
        business.currentObjective,
        business.primaryKpi,
        business.status,
        timestamp,
        timestamp,
      ],
    );
  }

  for (const tool of seededTools) {
    db.run(
      `
        INSERT OR IGNORE INTO tools (
          id, tool_name, category, business_id, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
      [
        tool.id,
        tool.toolName,
        tool.category,
        tool.businessId,
        tool.status,
        tool.notes,
      ],
    );
  }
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
  return queryAll<RunRecord>(
    db,
    `
      SELECT id, run_type, business_id, status, notes, started_at, completed_at
      FROM runs
      ORDER BY started_at DESC
      LIMIT ?
    `,
    [limit],
  );
}

export function createRun(
  db: Database,
  input: {
    runType: string;
    businessId?: string | null;
    status?: string;
    notes?: string;
    completedAt?: string | null;
  },
): RunRecord {
  const record: RunRecord = {
    id: crypto.randomUUID(),
    run_type: input.runType,
    business_id: input.businessId || null,
    status: input.status || "open",
    notes: input.notes || "",
    started_at: now(),
    completed_at: input.completedAt || null,
  };

  db.run(
    `
      INSERT INTO runs (
        id, run_type, business_id, status, notes, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.run_type,
      record.business_id,
      record.status,
      record.notes,
      record.started_at,
      record.completed_at,
    ],
  );

  return record;
}

export function listDecisions(db: Database, onlyOpen = false): DecisionRecord[] {
  const whereClause = onlyOpen ? "WHERE status = 'open'" : "";

  return queryAll<DecisionRecord>(
    db,
    `
      SELECT id, business_id, title, summary, authority_level, status, rationale, created_at
      FROM decisions
      ${whereClause}
      ORDER BY created_at DESC
    `,
  );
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
  },
): DecisionRecord {
  const record: DecisionRecord = {
    id: crypto.randomUUID(),
    business_id: input.businessId || null,
    title: input.title,
    summary: input.summary,
    authority_level: input.authorityLevel || "recommend",
    status: input.status || "open",
    rationale: input.rationale,
    created_at: now(),
  };

  db.run(
    `
      INSERT INTO decisions (
        id, business_id, title, summary, authority_level, status, rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      record.id,
      record.business_id,
      record.title,
      record.summary,
      record.authority_level,
      record.status,
      record.rationale,
      record.created_at,
    ],
  );

  return record;
}

export function listTools(db: Database): ToolRecord[] {
  return queryAll<ToolRecord>(
    db,
    `
      SELECT id, tool_name, category, business_id, status, notes
      FROM tools
      ORDER BY category ASC, tool_name ASC
    `,
  );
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
