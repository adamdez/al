import type { Database } from "sql.js";
import { AUTHORITY_LEVELS } from "./config.js";
import type {
  inspectChatSyncHealth,
  inspectDelegationBoundaryHealth,
  syncChatActionsToKernel,
} from "./chatAccountability.js";
import type { DocumentGovernanceReport } from "./docGovernance.js";
import {
  listBusinesses,
  listDecisions,
  listLaneAccessContracts,
  listOutcomeReviews,
  listPendingOutcomeReviewRequirements,
  listReviewDebts,
  listRuns,
  listTools,
  saveReport,
  summarizeReviewDebts,
} from "./repository.js";

function titleCaseAuthority(value: string): string {
  return AUTHORITY_LEVELS[value as keyof typeof AUTHORITY_LEVELS]?.label || value;
}

export function generateDailyBrief(db: Database): string {
  return generateDailyBriefWithContext(db, {});
}

export function generateDailyBriefWithContext(
  db: Database,
  input: {
    syncSummary?: Awaited<ReturnType<typeof syncChatActionsToKernel>>;
    chatSyncHealth?: Awaited<ReturnType<typeof inspectChatSyncHealth>>;
    delegationBoundaryHealth?: Awaited<ReturnType<typeof inspectDelegationBoundaryHealth>>;
    docGovernance?: DocumentGovernanceReport;
    backfilledCount?: number;
  },
): string {
  const businesses = listBusinesses(db);
  const openDecisions = listDecisions(db, true);
  const recentRuns = listRuns(db, 5);
  const recentOutcomeReviews = listOutcomeReviews(db, 5);
  const reviewDebts = listReviewDebts(db);
  const reviewDebtSummary = summarizeReviewDebts(reviewDebts);
  const pendingOutcomeReviews = listPendingOutcomeReviewRequirements(db);
  const lanes = listLaneAccessContracts(db);
  const tools = listTools(db);
  const missingTools = tools.filter((tool) => tool.status !== "connected");
  const blockedOrProvisionalLanes = lanes.filter((lane) => lane.status !== "live");
  const staleLanes = lanes.filter(
    (lane) => lane.status_note.toLowerCase().includes("stale"),
  );
  const staleBlockedOrProvisionalLanes = lanes.filter(
    (lane) =>
      (lane.status === "blocked" || lane.status === "provisional") &&
      lane.status_note.toLowerCase().includes("stale"),
  );

  const nextActions: string[] = [];

  if (openDecisions.length > 0) {
    nextActions.push(`Resolve ${openDecisions.length} open decision(s).`);
  }

  if (pendingOutcomeReviews.length > 0) {
    nextActions.push(`Record measurable outcome reviews for ${pendingOutcomeReviews.length} open review-debt item(s).`);
  }

  if (missingTools.length > 0) {
    nextActions.push("Choose the next missing or planned tool connection to unblock the kernel.");
  }

  if (blockedOrProvisionalLanes.length > 0) {
    nextActions.push("Promote the next provisional or blocked lane by wiring its minimum access contract.");
  }

  if (staleLanes.length > 0) {
    nextActions.push(`Refresh stale verification on ${staleLanes.length} lane(s) before trusting them as live.`);
  }

  if (reviewDebtSummary.veryOldOpen.length > 0) {
    nextActions.push(
      `Clear or review ${reviewDebtSummary.veryOldOpen.length} very old review-debt item(s) before they turn into institutional blind spots.`,
    );
  }

  nextActions.push(...(input.delegationBoundaryHealth?.nextActions || []));
  nextActions.push(...(input.chatSyncHealth?.nextActions || []));
  nextActions.push(...(input.docGovernance?.nextActions || []));

  if (recentRuns.length === 0) {
    nextActions.push("Create the first kernel run to establish operating cadence.");
  }

  const uniqueNextActions = Array.from(new Set(nextActions));

  if (uniqueNextActions.length === 0) {
    nextActions.push("Keep logging runs and decisions so the board layer stays current.");
  }

  const lines: string[] = [];

  lines.push("# AL Daily Brief");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Chat Sync Health");
  if (!input.chatSyncHealth) {
    lines.push("- Not evaluated for this brief.");
  } else if (!input.chatSyncHealth.attempted) {
    lines.push(`- Bridge health unavailable: ${input.chatSyncHealth.warning}`);
  } else {
    lines.push(`- Current supported remote jobs: ${input.chatSyncHealth.currentSupportedJobs}`);
    lines.push(`- Live unsynced remote jobs: ${input.chatSyncHealth.liveUnsyncedJobs}`);
    lines.push(`- Stale open jobs: ${input.chatSyncHealth.staleOpenJobs}`);
    lines.push(`- Manual confirmation needed: ${input.chatSyncHealth.manualConfirmationNeededJobs}`);
    lines.push(
      `- Missing consequential metadata: ${input.chatSyncHealth.missingConsequentialMetadata}`,
    );
    lines.push(
      `- Synced with incomplete review data: ${input.chatSyncHealth.syncedIncompleteReviewData}`,
    );
    lines.push(`- Failed sync attempts: ${input.chatSyncHealth.failedSyncAttempts}`);
    lines.push(`- Orphaned accountability rows: ${input.chatSyncHealth.orphanedAccountabilityRows}`);
    lines.push(`- Legacy known residue: ${input.chatSyncHealth.legacyKnownJobs}`);
    lines.push(`- Legacy ignored residue: ${input.chatSyncHealth.legacyIgnoredJobs}`);
    lines.push(`- Current unsupported jobs: ${input.chatSyncHealth.currentUnsupportedJobs}`);
    for (const group of input.chatSyncHealth.lineageBreakdown) {
      lines.push(`- Lineage ${group.lineage}: ${group.count}`);
    }
    for (const bucket of input.chatSyncHealth.ageBreakdown) {
      lines.push(`- Age ${bucket.bucket}: ${bucket.count}`);
    }
    if (input.chatSyncHealth.oldestOpenRemoteJob) {
      lines.push(
        `- Oldest open remote job: ${input.chatSyncHealth.oldestOpenRemoteJob.externalRef} | ${input.chatSyncHealth.oldestOpenRemoteJob.jobType} | ${input.chatSyncHealth.oldestOpenRemoteJob.status} | ${input.chatSyncHealth.oldestOpenRemoteJob.createdAt}`,
      );
    }
    for (const oldest of input.chatSyncHealth.oldestByFlag) {
      const label = oldest.flag.replace(/-/g, " ");
      lines.push(
        `- Oldest ${label}: ${oldest.externalRef} | ${oldest.status} | ${oldest.createdAt}`,
      );
    }
    for (const example of input.chatSyncHealth.liveRiskExamples) {
      lines.push(`- Live risk: ${example}`);
    }
    for (const example of input.chatSyncHealth.legacyResidueExamples) {
      lines.push(`- Legacy residue: ${example}`);
    }
  }

  lines.push("");
  lines.push("## Delegation Boundary");
  if (!input.delegationBoundaryHealth) {
    lines.push("- Not evaluated for this brief.");
  } else if (!input.delegationBoundaryHealth.attempted) {
    lines.push(`- Delegation boundary unavailable: ${input.delegationBoundaryHealth.warning}`);
  } else {
    lines.push(`- Contract status: ${input.delegationBoundaryHealth.contractStatus}`);
    lines.push(`- Last verified: ${input.delegationBoundaryHealth.lastVerifiedAt ?? "never"}`);
    lines.push(
      `- Remote function: ${input.delegationBoundaryHealth.remoteFunctionStatus ?? "unknown"} v${input.delegationBoundaryHealth.remoteFunctionVersion ?? "unknown"} | verify_jwt ${
        input.delegationBoundaryHealth.remoteVerifyJwt === null
          ? "unknown"
          : String(input.delegationBoundaryHealth.remoteVerifyJwt)
      }`,
    );
    lines.push(`- Local source fresh: ${input.delegationBoundaryHealth.localSourceFresh ? "yes" : "no"}`);
    lines.push(`- Contract note current: ${input.delegationBoundaryHealth.contractNoteCurrent ? "yes" : "no"}`);
    lines.push(`- Current canonical delegations: ${input.delegationBoundaryHealth.currentCanonicalJobs}`);
    lines.push(`- Canonical waiting within SLA: ${input.delegationBoundaryHealth.canonicalWaitingWithinSlaJobs}`);
    lines.push(`- Canonical waiting beyond SLA / needs confirmation: ${input.delegationBoundaryHealth.canonicalNeedsConfirmationJobs}`);
    lines.push(`- Canonical confirmed waiting: ${input.delegationBoundaryHealth.canonicalConfirmedWaitingJobs}`);
    lines.push(`- Canonical confirmed failed: ${input.delegationBoundaryHealth.canonicalConfirmedFailedJobs}`);
    lines.push(`- Canonical sync mismatch: ${input.delegationBoundaryHealth.syncMismatchJobs}`);
    lines.push(`- Legacy residue: ${input.delegationBoundaryHealth.legacyResidueJobs}`);
    lines.push(`- Deprecated-id usage seen: ${input.delegationBoundaryHealth.deprecatedIdUsageSeenJobs}`);
    lines.push(
      `- Active canonical ids: ${input.delegationBoundaryHealth.activeCanonicalIds.join(", ")}`,
    );
    lines.push(
      `- Legacy supported / deprecated locally: ${input.delegationBoundaryHealth.deprecatedLocallyIds.join(", ")}`,
    );
    for (const item of input.delegationBoundaryHealth.items) {
      lines.push(
        `- ${item.externalRef} | ${item.ceoId ?? "unknown"} | ${item.lineage} | ${item.idClassification} | ${item.status} | ${item.ageBucket} | ${item.action}`,
      );
      lines.push(`  ${item.note}`);
      if (item.latestConfirmation) {
        lines.push(
          `  Latest confirmation: ${item.latestConfirmation.confirmation_status} | ${item.latestConfirmation.actor} | ${item.latestConfirmation.created_at}`,
        );
      }
    }
  }

  lines.push("");
  lines.push("## Document Governance");
  if (!input.docGovernance) {
    lines.push("- Not evaluated for this brief.");
  } else {
    lines.push(`- Scanned at: ${input.docGovernance.scannedAt}`);
    lines.push(`- Vault root: ${input.docGovernance.vaultRoot}`);
    lines.push(`- Promoted source mappings: ${input.docGovernance.promotedSourceDocCount}`);
    lines.push(
      `- Missing critical external docs: ${input.docGovernance.totalMissingCriticalDocs}`,
    );
    for (const business of input.docGovernance.business) {
      lines.push(
        `- ${business.businessId} (${business.owner}) | scanned ${business.scannedFileCount} | critical ${business.criticalDocCount} | promoted ${business.promotedCriticalDocCount} | missing ${business.missingCriticalDocCount}`,
      );
      for (const missing of business.missingCriticalDocs.slice(0, 5)) {
        lines.push(`  Missing: ${missing.sourcePath}`);
      }
      if (business.missingCriticalDocs.length > 5) {
        lines.push(`  ... ${business.missingCriticalDocs.length - 5} more`);
      }
    }
  }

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
  lines.push("## Review Debt");
  lines.push(`- Pending review: ${reviewDebtSummary.pending}`);
  lines.push(`- Ready for review: ${reviewDebtSummary.ready}`);
  lines.push(`- Incomplete metadata: ${reviewDebtSummary.incomplete}`);
  lines.push(`- Backfilled legacy debt: ${reviewDebtSummary.backfilled}`);
  if (reviewDebtSummary.oldestOpen) {
    lines.push(
      `- Oldest open debt: ${reviewDebtSummary.oldestOpen.linked_runtime_ref} | ${reviewDebtSummary.oldestOpen.owner} | ${reviewDebtSummary.oldestOpen.created_at}`,
    );
  }
  if (reviewDebtSummary.oldestReady) {
    lines.push(
      `- Oldest ready debt: ${reviewDebtSummary.oldestReady.linked_runtime_ref} | ${reviewDebtSummary.oldestReady.owner} | ${reviewDebtSummary.oldestReady.created_at}`,
    );
  }
  if (reviewDebtSummary.veryOldOpen.length > 0) {
    lines.push(`- Very old open debt: ${reviewDebtSummary.veryOldOpen.length} item(s) are 8d+ old`);
  }
  if (reviewDebtSummary.byBusiness.length === 0) {
    lines.push("- None.");
  } else {
    for (const group of reviewDebtSummary.byBusiness) {
      lines.push(
        `- Business ${group.businessId ?? "shared"} | total ${group.total} | pending ${group.pending} | ready ${group.ready}`,
      );
    }
    for (const group of reviewDebtSummary.byOwner) {
      lines.push(`- Owner ${group.owner} | total ${group.total} | pending ${group.pending} | ready ${group.ready}`);
    }
    for (const group of reviewDebtSummary.bySourceType) {
      lines.push(
        `- Source ${group.sourceType} | total ${group.total} | pending ${group.pending} | ready ${group.ready}`,
      );
    }
    for (const group of reviewDebtSummary.byAgeBucket) {
      lines.push(`- Age ${group.bucket} | total ${group.total} | pending ${group.pending} | ready ${group.ready}`);
    }
  }

  lines.push("");
  lines.push("## Open Review-Debt Items");
  if (pendingOutcomeReviews.length === 0) {
    lines.push("- None.");
  } else {
    for (const item of pendingOutcomeReviews) {
      lines.push(`- ${item.label} (${item.business_id ?? "shared"}) -> ${item.runtime_ref}`);
      lines.push(`  ${item.required_reason}`);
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
  lines.push("## Lane Access Status");
  for (const lane of lanes) {
    const staleFlag = lane.status_note.toLowerCase().includes("stale") ? " | STALE" : "";
    lines.push(`- ${lane.lane_id} | ${lane.status}${staleFlag}${lane.business_id ? ` | ${lane.business_id}` : ""}`);
    lines.push(`  ${lane.status_note}`);
    lines.push(
      `  Last verified: ${lane.last_verified_at ?? "never"} | threshold: ${lane.verification_staleness_days}d | source: ${lane.last_verification_source} | by: ${lane.last_verified_by ?? "unknown"}`,
    );
  }

  if (staleBlockedOrProvisionalLanes.length > 0) {
    lines.push("");
    lines.push("## Stale Blocked Or Provisional Lanes");
    for (const lane of staleBlockedOrProvisionalLanes) {
      lines.push(`- ${lane.lane_id} | ${lane.status}`);
      lines.push(`  ${lane.status_note}`);
    }
  }

  lines.push("");
  lines.push("## Recent Outcome Reviews");
  if (recentOutcomeReviews.length === 0) {
    lines.push("- None yet.");
  } else {
    for (const review of recentOutcomeReviews) {
      lines.push(
        `- ${review.linked_runtime_ref} | ${review.final_verdict} | ${review.primary_metric} ${review.baseline_value} -> ${review.observed_value}`,
      );
    }
  }

  lines.push("");
  lines.push("## Next Recommended Actions");
  for (const action of uniqueNextActions.length > 0 ? uniqueNextActions : nextActions) {
    lines.push(`- ${action}`);
  }

  return lines.join("\n");
}

export function generateAndStoreDailyBrief(
  db: Database,
  input: Parameters<typeof generateDailyBriefWithContext>[1] = {},
): string {
  const content = generateDailyBriefWithContext(db, input);
  saveReport(db, {
    reportType: "daily_brief",
    content,
  });
  return content;
}
