import type { Database } from "sql.js";
import { AUTHORITY_LEVELS } from "./config.js";
import {
  listBusinesses,
  listDecisions,
  listRuns,
  listTools,
  saveReport,
} from "./repository.js";

function titleCaseAuthority(value: string): string {
  return AUTHORITY_LEVELS[value as keyof typeof AUTHORITY_LEVELS]?.label || value;
}

export function generateDailyBrief(db: Database): string {
  const businesses = listBusinesses(db);
  const openDecisions = listDecisions(db, true);
  const recentRuns = listRuns(db, 5);
  const tools = listTools(db);
  const missingTools = tools.filter((tool) => tool.status !== "connected");

  const nextActions: string[] = [];

  if (openDecisions.length > 0) {
    nextActions.push(`Resolve ${openDecisions.length} open decision(s).`);
  }

  if (missingTools.length > 0) {
    nextActions.push("Choose the next missing or planned tool connection to unblock the kernel.");
  }

  if (recentRuns.length === 0) {
    nextActions.push("Create the first kernel run to establish operating cadence.");
  }

  if (nextActions.length === 0) {
    nextActions.push("Keep logging runs and decisions so the board layer stays current.");
  }

  const lines: string[] = [];

  lines.push("# AL Daily Brief");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Current Businesses");
  for (const business of businesses) {
    lines.push(
      `- ${business.name} (${business.id}) | KPI: ${business.primary_kpi} | Objective: ${business.current_objective} | Status: ${business.status}`,
    );
  }

  lines.push("");
  lines.push("## Open Decisions");
  if (openDecisions.length === 0) {
    lines.push("- None.");
  } else {
    for (const decision of openDecisions) {
      lines.push(
        `- ${decision.title} [${titleCaseAuthority(decision.authority_level)}] (${decision.business_id ?? "shared"})`,
      );
      lines.push(`  ${decision.summary}`);
      lines.push(`  Rationale: ${decision.rationale}`);
    }
  }

  lines.push("");
  lines.push("## Recent Runs");
  if (recentRuns.length === 0) {
    lines.push("- None yet.");
  } else {
    for (const run of recentRuns) {
      lines.push(
        `- ${run.run_type} | Business: ${run.business_id ?? "shared"} | Status: ${run.status} | Started: ${run.started_at}`,
      );
      if (run.notes) {
        lines.push(`  Notes: ${run.notes}`);
      }
    }
  }

  lines.push("");
  lines.push("## Missing Or Planned Tools");
  if (missingTools.length === 0) {
    lines.push("- None.");
  } else {
    for (const tool of missingTools) {
      lines.push(`- ${tool.tool_name} (${tool.status})${tool.business_id ? ` [${tool.business_id}]` : ""}`);
      lines.push(`  ${tool.notes}`);
    }
  }

  lines.push("");
  lines.push("## Next Recommended Actions");
  for (const action of nextActions) {
    lines.push(`- ${action}`);
  }

  return lines.join("\n");
}

export function generateAndStoreDailyBrief(db: Database): string {
  const content = generateDailyBrief(db);
  saveReport(db, {
    reportType: "daily_brief",
    content,
  });
  return content;
}
