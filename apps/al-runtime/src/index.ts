import { loadConfig, type AuthorityLevel } from "./config.js";
import { initializeDatabase, withDatabase } from "./db.js";
import { generateAndStoreDailyBrief } from "./brief.js";
import fs from "node:fs/promises";
import path from "node:path";
import {
  confirmDelegationBoundary,
  inspectDelegationBoundaryHealth,
  inspectChatSyncHealth,
  repairChatJobDispatchMetadata,
  syncChatActionsToKernel,
  verifyDelegationBoundaryEvidence,
} from "./chatAccountability.js";
import {
  backfillMissingReviewDebts,
  createDecision,
  createOutcomeReview,
  createRun,
  type ExpectedDirection,
  type FinalVerdict,
  getBusinessById,
  getDecisionById,
  getRunById,
  listBusinesses,
  listDecisions,
  listLaneAccessContracts,
  listOutcomeReviews,
  listPendingOutcomeReviewRequirements,
  listReviewDebts,
  listReports,
  listRuns,
  listTools,
  refreshLaneVerification,
  resolveRuntimeRef,
  seedCoreData,
  summarizeReviewDebts,
  touchToolVerification,
  updateDecision,
  updateRun,
} from "./repository.js";
import {
  buildBenchmarkTemplate,
  compareBenchmarkRuns,
  generateAndStoreWeeklyBenchmarkReview,
  listBenchmarkCases,
  listBenchmarkFailureLibrary,
  listBenchmarkRuns,
  runBenchmarkEvaluation,
} from "./benchmark.js";
import {
  buildLayeredRunTemplate,
  ensurePromptRegistry,
  listOrchestrationJobs,
  listOrchestrationOutputs,
  listPromptTemplates,
  listTaskPolicies,
  runLayeredOrchestration,
  type LayeredRunInput,
} from "./orchestration.js";
import { defaultOwnerForBusiness } from "./ceoIdentity.js";
import {
  inspectDocumentGovernance,
  type DocumentGovernanceReport,
} from "./docGovernance.js";

function getFlag(args: string[], flag: string): string | undefined {
  const key = `--${flag}`;
  const exact = args.find((arg) => arg.startsWith(`${key}=`));
  if (exact) {
    return exact.slice(key.length + 1);
  }

  const index = args.indexOf(key);
  if (index >= 0) {
    return args[index + 1];
  }

  return undefined;
}

function parseBooleanFlag(args: string[], flag: string): boolean | undefined {
  const value = getFlag(args, flag);
  if (value === undefined) {
    return undefined;
  }

  if (value === "true" || value === "1" || value === "yes") {
    return true;
  }

  if (value === "false" || value === "0" || value === "no") {
    return false;
  }

  throw new Error(`Invalid boolean for --${flag}: "${value}". Use true or false.`);
}

function parseNumberFlag(args: string[], flag: string): number | undefined {
  const value = getFlag(args, flag);
  if (value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid number for --${flag}: "${value}".`);
  }

  return parsed;
}

function printHelp(): void {
  console.log(`AL runtime commands

  init
  seed
  status
  list-businesses
  list-tools
  list-lanes
  list-review-debts
  list-benchmark-cases
  list-benchmark-failures
  benchmark-template --path ./.tmp/benchmark-template.json --contender-type challenger --name "routing-v2" --change-lever routing --change-note "Prefer browser lane first"
  run-benchmarks --input ./.tmp/benchmark-template.json
  list-benchmark-runs --limit 10
  compare-benchmark-runs --baseline BASELINE_RUN_ID --candidate CANDIDATE_RUN_ID
  weekly-benchmark-review --days 7
  seed-prompt-registry
  list-prompt-templates --role reviewer
  list-task-policies
  layered-orchestration-template --path ./.tmp/layered-orchestration-template.json
  run-layered-orchestration --input ./.tmp/layered-orchestration-template.json
  list-orchestration-jobs --limit 30 --run-label layered-run-2026-04-06
  list-orchestration-outputs --job JOB_ID --limit 30
  sync-chat-actions
  list-chat-sync-health
  list-delegation-boundary-health
  list-doc-governance
  verify-delegation-boundary --refresh-source true
  confirm-delegation-boundary --job-ref supabase:al_job:1 --status confirmed_waiting --actor Dez --note "Checked remote row manually; still waiting."
  list-outcome-reviews
  refresh-lane-verification --lane board-feed-executive-office
  refresh-lane-verification --group dominion --source manual --actor Dez
  repair-chat-job-metadata --job-id 3 --actor Dez --reason "retrofit metadata" --business dominion --change "Board feed routing change" --outcome "Reduce founder interrupts" --metric founder_interrupts_per_week --direction decrease --delta 2
  create-run --run-type review --business dominion --status open --notes "Weekly operating review."
  create-run --run-type deployment --business dominion --status completed --notes "Prompt rollout." --intended-outcome "Improve board-feed clarity" --metric founder_interrupts_per_week --direction decrease --delta 2 --window "14d post-change"
  complete-run --id RUN_ID --notes "Completed cleanly."
  update-run-status --id RUN_ID --status in_progress --notes "Review is underway."
  log-decision --business dominion --title "Keep scope narrow" --summary "Stage 0 only." --rationale "The kernel should stay inspectable." --authority recommend
  log-decision --business dominion --title "Tighten board feed" --summary "Reduce founder interrupts." --rationale "Cleaner approval routing." --authority execute_if_safe --status approved --intended-outcome "Reduce founder interrupts" --metric founder_interrupts_per_week --direction decrease --delta 2
  close-decision --id DECISION_ID --status closed --summary "Closed after review." --rationale "No further action needed."
  update-decision-status --id DECISION_ID --status approved
  log-outcome-review --runtime-ref kernel:decision:DECISION_ID --change "Closed-routing change" --outcome "Improve realized gross profit" --metric realized_gross_profit --baseline 10000 --actual 12500 --window "14d post-change" --owner "Jerry" --direction increase --delta 1000 --risk-notes "No trust or compliance issues surfaced." --verdict keep
  daily-brief
`);
}

async function ensureInitialized(): Promise<ReturnType<typeof loadConfig>> {
  const config = loadConfig();
  await initializeDatabase(config);
  return config;
}

function resolveKernelPath(config: ReturnType<typeof loadConfig>, targetPath: string): string {
  if (path.isAbsolute(targetPath)) {
    return targetPath;
  }

  return path.resolve(config.alRoot, targetPath);
}

function parseNullableBusinessId(value: string | undefined): string | null {
  if (!value || value === "none" || value === "null" || value === "shared") {
    return null;
  }

  return value;
}

function parseAuthorityLevel(value: string | undefined): AuthorityLevel {
  const authority = value || "recommend";

  if (
    authority !== "info" &&
    authority !== "recommend" &&
    authority !== "execute_if_safe" &&
    authority !== "human_approval_required"
  ) {
    throw new Error(
      `Invalid authority level "${authority}". Use info, recommend, execute_if_safe, or human_approval_required.`,
    );
  }

  return authority;
}

type RunStatus = "open" | "in_progress" | "blocked" | "completed" | "cancelled";
type DecisionStatus = "open" | "approved" | "rejected" | "closed";

function parseRunStatus(value: string | undefined, fallback: RunStatus = "open"): RunStatus {
  const status = (value || fallback) as RunStatus;

  if (
    status !== "open" &&
    status !== "in_progress" &&
    status !== "blocked" &&
    status !== "completed" &&
    status !== "cancelled"
  ) {
    throw new Error(
      `Invalid run status "${status}". Use open, in_progress, blocked, completed, or cancelled.`,
    );
  }

  return status;
}

function parseDecisionStatus(
  value: string | undefined,
  fallback: DecisionStatus = "open",
): DecisionStatus {
  const status = (value || fallback) as DecisionStatus;

  if (
    status !== "open" &&
    status !== "approved" &&
    status !== "rejected" &&
    status !== "closed"
  ) {
    throw new Error(
      `Invalid decision status "${status}". Use open, approved, rejected, or closed.`,
    );
  }

  return status;
}

function parseExpectedDirection(value: string | undefined): ExpectedDirection {
  const direction = (value || "").trim();

  if (direction !== "increase" && direction !== "decrease" && direction !== "hold") {
    throw new Error(
      `Invalid expected direction "${direction}". Use increase, decrease, or hold.`,
    );
  }

  return direction;
}

function parseFinalVerdict(value: string | undefined): FinalVerdict {
  const verdict = (value || "").trim();

  if (verdict !== "keep" && verdict !== "revise" && verdict !== "rollback" && verdict !== "kill") {
    throw new Error(`Invalid final verdict "${verdict}". Use keep, revise, rollback, or kill.`);
  }

  return verdict;
}

function isReviewRequiredRunType(runType: string): boolean {
  return [
    "experiment",
    "launch",
    "deployment",
    "spend_change",
    "routing_change",
    "structural_change",
  ].includes(runType);
}

function isReviewRequiredAuthority(authorityLevel: AuthorityLevel): boolean {
  return authorityLevel === "execute_if_safe" || authorityLevel === "human_approval_required";
}

function parseReviewDebtMetadata(
  args: string[],
  input: {
    reviewRequired: boolean;
    defaultChangeUnderReview: string;
    defaultOwner: string;
  },
):
  | {
      intendedBusinessOutcome: string;
      primaryMetric: string;
      expectedDirection: ExpectedDirection;
      minimumMeaningfulDelta: number;
      owner: string;
      changeUnderReview: string;
      comparisonWindow?: string | null;
      riskTrustComplianceNotes?: string | null;
    }
  | undefined {
  if (!input.reviewRequired) {
    return undefined;
  }

  const intendedBusinessOutcome = getFlag(args, "intended-outcome");
  const primaryMetric = getFlag(args, "metric");
  const rawExpectedDirection = getFlag(args, "direction");
  const rawMinimumMeaningfulDelta = getFlag(args, "delta");
  const owner = getFlag(args, "owner") || input.defaultOwner;
  const changeUnderReview = getFlag(args, "change") || input.defaultChangeUnderReview;
  const comparisonWindow = getFlag(args, "window") || null;
  const riskTrustComplianceNotes = getFlag(args, "risk-notes") || null;

  if (
    !intendedBusinessOutcome ||
    !primaryMetric ||
    !rawExpectedDirection ||
    rawMinimumMeaningfulDelta === undefined
  ) {
    throw new Error(
      "Review-required changes must include --intended-outcome, --metric, --direction, and --delta.",
    );
  }

  const expectedDirection = parseExpectedDirection(rawExpectedDirection);
  const minimumMeaningfulDelta = parseNumberFlag(args, "delta");
  if (minimumMeaningfulDelta === undefined) {
    throw new Error(
      "Review-required changes must include --intended-outcome, --metric, --direction, and --delta.",
    );
  }

  return {
    intendedBusinessOutcome,
    primaryMetric,
    expectedDirection,
    minimumMeaningfulDelta,
    owner,
    changeUnderReview,
    comparisonWindow,
    riskTrustComplianceNotes,
  };
}

function assertBusinessExists(
  db: Parameters<typeof getBusinessById>[0],
  businessId: string | null,
): void {
  if (!businessId) {
    return;
  }

  const business = getBusinessById(db, businessId);
  if (!business) {
    throw new Error(`Unknown business "${businessId}". Run list-businesses to see valid ids.`);
  }
}

function assertRunExists(
  db: Parameters<typeof getRunById>[0],
  runId: string,
): void {
  const run = getRunById(db, runId);
  if (!run) {
    throw new Error(`Run "${runId}" not found.`);
  }
}

function assertDecisionExists(
  db: Parameters<typeof getDecisionById>[0],
  decisionId: string,
): void {
  const decision = getDecisionById(db, decisionId);
  if (!decision) {
    throw new Error(`Decision "${decisionId}" not found.`);
  }
}

function noteKernelSelfCheck(
  db: Parameters<typeof touchToolVerification>[0],
  actor: string,
): void {
  touchToolVerification(db, {
    toolIds: ["local-sqlite", "kernel-cli"],
    source: "inferred",
    actor,
  });
}

async function prepareOperatorState(
  db: Parameters<typeof listBusinesses>[0],
  config: ReturnType<typeof loadConfig>,
  actor: string,
): Promise<{
  syncSummary: Awaited<ReturnType<typeof syncChatActionsToKernel>>;
  backfilledCount: number;
  chatSyncHealth: Awaited<ReturnType<typeof inspectChatSyncHealth>>;
  delegationBoundaryHealth: Awaited<ReturnType<typeof inspectDelegationBoundaryHealth>>;
  docGovernance: DocumentGovernanceReport;
}> {
  noteKernelSelfCheck(db, actor);
  const syncSummary = await syncChatActionsToKernel(db, config);
  const backfilled = backfillMissingReviewDebts(db);
  const chatSyncHealth = await inspectChatSyncHealth(db, config, syncSummary);
  const delegationBoundaryHealth = await inspectDelegationBoundaryHealth(
    db,
    config,
    syncSummary,
  );
  const docGovernance = await inspectDocumentGovernance(config);

  return {
    syncSummary,
    backfilledCount: backfilled.length,
    chatSyncHealth,
    delegationBoundaryHealth,
    docGovernance,
  };
}

function printChatSyncSummary(
  syncSummary: Awaited<ReturnType<typeof syncChatActionsToKernel>>,
): void {
  if (!syncSummary.attempted) {
    console.log(`Chat sync: ${syncSummary.warning}`);
    return;
  }

  console.log(
    `Chat sync: fetched ${syncSummary.fetched} | created ${syncSummary.createdRuns} | updated ${syncSummary.updatedRuns} | complete debt ${syncSummary.syncedCompleteReviewDebt} | incomplete debt ${syncSummary.syncedIncompleteReviewDebt} | missing metadata skipped ${syncSummary.jobsSkippedDueMissingConsequentialMetadata} | invalid contract ${syncSummary.jobsFailedInvalidDispatchContract} | skipped ${syncSummary.skipped}`,
  );
  if (syncSummary.errors.length > 0) {
    console.log(`Chat sync errors: ${syncSummary.errors.length}`);
    for (const error of syncSummary.errors.slice(0, 5)) {
      console.log(`- ${error}`);
    }
  }
}

function printChatSyncHealth(
  chatSyncHealth: Awaited<ReturnType<typeof inspectChatSyncHealth>>,
): void {
  if (!chatSyncHealth.attempted) {
    console.log(`Chat bridge health: ${chatSyncHealth.warning}`);
    return;
  }

  console.log(
    `Chat bridge health: current supported ${chatSyncHealth.currentSupportedJobs} | live unsynced ${chatSyncHealth.liveUnsyncedJobs} | stale open ${chatSyncHealth.staleOpenJobs} | manual confirmation needed ${chatSyncHealth.manualConfirmationNeededJobs} | missing consequential metadata ${chatSyncHealth.missingConsequentialMetadata} | incomplete synced review data ${chatSyncHealth.syncedIncompleteReviewData} | failed sync attempts ${chatSyncHealth.failedSyncAttempts} | orphaned rows ${chatSyncHealth.orphanedAccountabilityRows}`,
  );
  console.log(
    `Chat bridge residue: legacy known ${chatSyncHealth.legacyKnownJobs} | legacy ignored ${chatSyncHealth.legacyIgnoredJobs} | current unsupported ${chatSyncHealth.currentUnsupportedJobs}`,
  );
  for (const group of chatSyncHealth.lineageBreakdown) {
    console.log(`Chat lineage: ${group.lineage} | ${group.count}`);
  }
  for (const bucket of chatSyncHealth.ageBreakdown) {
    console.log(`Chat age: ${bucket.bucket} | ${bucket.count}`);
  }
  if (chatSyncHealth.oldestOpenRemoteJob) {
    console.log(
      `Oldest open remote job: ${chatSyncHealth.oldestOpenRemoteJob.externalRef} | ${chatSyncHealth.oldestOpenRemoteJob.jobType} | ${chatSyncHealth.oldestOpenRemoteJob.status} | ${chatSyncHealth.oldestOpenRemoteJob.createdAt}`,
    );
  }
  for (const oldest of chatSyncHealth.oldestByFlag) {
    const label = oldest.flag.replace(/-/g, " ");
    console.log(
      `Oldest ${label}: ${oldest.externalRef} | ${oldest.status} | ${oldest.createdAt}`,
    );
  }
  for (const example of chatSyncHealth.liveRiskExamples) {
    console.log(`Live risk: ${example}`);
  }
  for (const example of chatSyncHealth.legacyResidueExamples) {
    console.log(`Legacy residue: ${example}`);
  }
}

function printDelegationBoundaryHealth(
  boundaryHealth: Awaited<ReturnType<typeof inspectDelegationBoundaryHealth>>,
): void {
  if (!boundaryHealth.attempted) {
    console.log(`Delegation boundary: ${boundaryHealth.warning}`);
    return;
  }

  console.log(
    `Delegation boundary: ${boundaryHealth.contractStatus} | canonical within SLA ${boundaryHealth.canonicalWaitingWithinSlaJobs} | needs confirmation ${boundaryHealth.canonicalNeedsConfirmationJobs} | confirmed waiting ${boundaryHealth.canonicalConfirmedWaitingJobs} | confirmed failed ${boundaryHealth.canonicalConfirmedFailedJobs} | sync mismatch ${boundaryHealth.syncMismatchJobs} | legacy residue ${boundaryHealth.legacyResidueJobs} | deprecated-id usage seen ${boundaryHealth.deprecatedIdUsageSeenJobs}`,
  );
  console.log(
    `Delegation evidence: checked ${boundaryHealth.lastVerifiedAt ?? "never"} | remote ${boundaryHealth.remoteFunctionStatus ?? "unknown"} v${boundaryHealth.remoteFunctionVersion ?? "unknown"} | verify_jwt ${
      boundaryHealth.remoteVerifyJwt === null ? "unknown" : String(boundaryHealth.remoteVerifyJwt)
    } | source fresh ${boundaryHealth.localSourceFresh ? "yes" : "no"} | contract note current ${
      boundaryHealth.contractNoteCurrent ? "yes" : "no"
    }`,
  );
  console.log(
    `Delegation ids: active canonical ${boundaryHealth.activeCanonicalIds.join(", ")} | legacy supported / deprecated locally ${boundaryHealth.deprecatedLocallyIds.join(", ")}`,
  );
  for (const item of boundaryHealth.items) {
    console.log(
      `Delegation item: ${item.externalRef} | ${item.ceoId ?? "unknown"} | ${item.lineage} | ${item.idClassification} | ${item.status} | ${item.ageBucket} | ${item.action}`,
    );
    console.log(`  ${item.note}`);
    if (item.latestConfirmation) {
      console.log(
        `  Latest confirmation: ${item.latestConfirmation.confirmation_status} | ${item.latestConfirmation.actor} | ${item.latestConfirmation.created_at}`,
      );
    }
  }
  if (boundaryHealth.nextActions.length > 0) {
    console.log("Delegation next actions:");
    for (const action of boundaryHealth.nextActions) {
      console.log(`- ${action}`);
    }
  }
}

function printDocumentGovernance(report: DocumentGovernanceReport): void {
  console.log(
    `Document governance: missing critical docs ${report.totalMissingCriticalDocs} | promoted source mappings ${report.promotedSourceDocCount} | scanned at ${report.scannedAt}`,
  );
  console.log(`Document governance vault root: ${report.vaultRoot}`);

  for (const business of report.business) {
    console.log(
      `Document governance ${business.businessId}: scanned ${business.scannedFileCount} | critical ${business.criticalDocCount} | promoted ${business.promotedCriticalDocCount} | missing ${business.missingCriticalDocCount} | owner ${business.owner}`,
    );
    console.log(`  Source roots: ${business.sourceRoots.join(", ")}`);

    for (const missing of business.missingCriticalDocs.slice(0, 10)) {
      console.log(
        `  Missing critical source: ${missing.sourcePath} | modified ${missing.lastModifiedAt} | size ${missing.sizeBytes} bytes`,
      );
    }

    if (business.missingCriticalDocs.length > 10) {
      console.log(
        `  ... ${business.missingCriticalDocs.length - 10} additional missing critical source docs`,
      );
    }
  }
}

function printDelegationBoundaryCheck(
  result: Awaited<ReturnType<typeof verifyDelegationBoundaryEvidence>>,
): void {
  console.log(
    `Delegation boundary check: ${result.contractStatus} | checked ${result.check.checked_at} | remote ${result.check.function_status} v${
      result.check.function_version ?? "unknown"
    } | verify_jwt ${
      result.check.verify_jwt === null ? "unknown" : String(result.check.verify_jwt)
    }`,
  );
  console.log(
    `Local evidence: source ${result.check.local_source_present ? "present" : "missing"} | source fresh ${
      result.check.local_source_fresh ? "yes" : "no"
    } | contract note ${result.check.contract_note_present ? "present" : "missing"} | contract note current ${
      result.check.contract_note_current ? "yes" : "no"
    } | refreshed source ${result.check.refreshed_source ? "yes" : "no"}`,
  );
  console.log(`Notes: ${result.check.notes}`);
}

function buildOperationalNextActions(input: {
  chatSyncHealth: Awaited<ReturnType<typeof inspectChatSyncHealth>>;
  delegationBoundaryHealth: Awaited<ReturnType<typeof inspectDelegationBoundaryHealth>>;
  docGovernance: DocumentGovernanceReport;
  pendingOutcomeReviews: number;
  staleBlockedOrProvisionalLaneCount: number;
  staleLaneCount: number;
  veryOldReviewDebtCount: number;
}): string[] {
  const actions: string[] = [];

  actions.push(...input.delegationBoundaryHealth.nextActions);
  actions.push(...input.chatSyncHealth.nextActions);
  actions.push(...input.docGovernance.nextActions);

  if (input.pendingOutcomeReviews > 0) {
    actions.push(
      `Act now: finish measurable review on ${input.pendingOutcomeReviews} open review-debt item(s).`,
    );
  }

  if (input.veryOldReviewDebtCount > 0) {
    actions.push(
      `Act now: clear ${input.veryOldReviewDebtCount} very old review-debt item(s) before they become blind spots.`,
    );
  }

  if (input.staleBlockedOrProvisionalLaneCount > 0) {
    actions.push(
      `Act now: refresh or reclassify ${input.staleBlockedOrProvisionalLaneCount} stale blocked/provisional lane(s).`,
    );
  } else if (input.staleLaneCount > 0) {
    actions.push(`Observe: refresh ${input.staleLaneCount} stale lane(s) before trusting them as live.`);
  }

  if (actions.length === 0) {
    actions.push("No immediate control breach detected. Keep review debt and lane freshness current.");
  }

  return Array.from(new Set(actions)).slice(0, 6);
}

async function run(): Promise<void> {
  const [, , command, ...args] = process.argv;

  if (!command) {
    printHelp();
    return;
  }

  const config = await ensureInitialized();

  switch (command) {
    case "init": {
      console.log(`Initialized AL database at ${config.dbPath}`);
      return;
    }

    case "seed": {
      await withDatabase(config, async (db) => {
        seedCoreData(db);
      });
      console.log("Seeded AL Kernel businesses and tools.");
      return;
    }

    case "status": {
      await withDatabase(config, async (db) => {
        const {
          syncSummary,
          backfilledCount,
          chatSyncHealth,
          delegationBoundaryHealth,
          docGovernance,
        } = await prepareOperatorState(
          db,
          config,
          "status",
        );
        const businesses = listBusinesses(db);
        const decisions = listDecisions(db, true);
        const runs = listRuns(db, 5);
        const pendingOutcomeReviews = listPendingOutcomeReviewRequirements(db);
        const reviewDebts = listReviewDebts(db);
        const debtSummary = summarizeReviewDebts(reviewDebts);
        const outcomeReviews = listOutcomeReviews(db, 5);
        const tools = listTools(db);
        const lanes = listLaneAccessContracts(db);
        const reports = listReports(db, 3);
        const liveLanes = lanes.filter((lane) => lane.status === "live").length;
        const staleLanes = lanes.filter((lane) =>
          lane.status_note.toLowerCase().includes("stale"),
        );
        const staleBlockedOrProvisionalLanes = lanes.filter(
          (lane) =>
            (lane.status === "blocked" || lane.status === "provisional") &&
            lane.status_note.toLowerCase().includes("stale"),
        );

        console.log(`AL root: ${config.alRoot}`);
        console.log(`Database: ${config.dbPath}`);
        printChatSyncSummary(syncSummary);
        printChatSyncHealth(chatSyncHealth);
        printDelegationBoundaryHealth(delegationBoundaryHealth);
        printDocumentGovernance(docGovernance);
        if (backfilledCount > 0) {
          console.log(`Backfilled legacy review debt: ${backfilledCount}`);
        }
        console.log("");
        console.log("Businesses:");
        for (const business of businesses) {
          console.log(`- ${business.name} (${business.id}) | ${business.primary_kpi} | ${business.status}`);
        }
        console.log("");
        console.log(`Open decisions: ${decisions.length}`);
        console.log(`Recent runs: ${runs.length}`);
        console.log(`Outcome reviews stored: ${outcomeReviews.length}`);
        console.log(
          `Review debt: ${reviewDebts.length} total | ${debtSummary.pending} pending | ${debtSummary.ready} ready | ${debtSummary.incomplete} incomplete | ${debtSummary.backfilled} backfilled`,
        );
        console.log(`Pending required reviews: ${pendingOutcomeReviews.length}`);
        if (debtSummary.oldestOpen) {
          console.log(
            `Oldest open review debt: ${debtSummary.oldestOpen.linked_runtime_ref} | ${debtSummary.oldestOpen.owner} | ${debtSummary.oldestOpen.created_at}`,
          );
        }
        if (debtSummary.oldestReady) {
          console.log(
            `Oldest ready review debt: ${debtSummary.oldestReady.linked_runtime_ref} | ${debtSummary.oldestReady.owner} | ${debtSummary.oldestReady.created_at}`,
          );
        }
        if (debtSummary.veryOldOpen.length > 0) {
          console.log(`Very old open review debt: ${debtSummary.veryOldOpen.length} item(s) are 8d+ old.`);
        }
        for (const group of debtSummary.byBusiness) {
          console.log(
            `Review debt by business: ${group.businessId ?? "shared"} | ${group.total} total | ${group.pending} pending | ${group.ready} ready`,
          );
        }
        for (const group of debtSummary.byOwner) {
          console.log(
            `Review debt by owner: ${group.owner} | ${group.total} total | ${group.pending} pending | ${group.ready} ready`,
          );
        }
        for (const group of debtSummary.byAgeBucket) {
          console.log(
            `Review debt by age: ${group.bucket} | ${group.total} total | ${group.pending} pending | ${group.ready} ready`,
          );
        }
        for (const group of debtSummary.bySourceType) {
          console.log(
            `Review debt by source: ${group.sourceType} | ${group.total} total | ${group.pending} pending | ${group.ready} ready`,
          );
        }
        console.log(`Tools tracked: ${tools.length}`);
        console.log(`Lanes tracked: ${lanes.length} (${liveLanes} live)`);
        console.log(`Stale lanes: ${staleLanes.length}`);
        console.log(`Stale blocked/provisional lanes: ${staleBlockedOrProvisionalLanes.length}`);
        console.log(`Reports stored: ${reports.length}`);
        console.log("");
        console.log("Next actions:");
        for (const action of buildOperationalNextActions({
          chatSyncHealth,
          delegationBoundaryHealth,
          docGovernance,
          pendingOutcomeReviews: pendingOutcomeReviews.length,
          staleBlockedOrProvisionalLaneCount: staleBlockedOrProvisionalLanes.length,
          staleLaneCount: staleLanes.length,
          veryOldReviewDebtCount: debtSummary.veryOldOpen.length,
        })) {
          console.log(`- ${action}`);
        }
      });
      return;
    }

    case "list-businesses": {
      await withDatabase(config, async (db) => {
        const businesses = listBusinesses(db);
        for (const business of businesses) {
          console.log(
            `${business.id} | ${business.name} | ${business.type} | KPI: ${business.primary_kpi} | Status: ${business.status}`,
          );
        }
      });
      return;
    }

    case "list-tools": {
      await withDatabase(config, async (db) => {
        noteKernelSelfCheck(db, "list-tools");
        const tools = listTools(db);
        for (const tool of tools) {
          console.log(
            `${tool.id} | ${tool.tool_name} | ${tool.category} | ${tool.status}${tool.business_id ? ` | ${tool.business_id}` : ""}`,
          );
          console.log(
            `  Freshness: last verified ${tool.last_verified_at ?? "never"} | threshold ${tool.verification_staleness_days}d | source ${tool.last_verification_source} | by ${tool.last_verified_by ?? "unknown"}`,
          );
        }
      });
      return;
    }

    case "list-lanes": {
      await withDatabase(config, async (db) => {
        noteKernelSelfCheck(db, "list-lanes");
        const lanes = listLaneAccessContracts(db);
        for (const lane of lanes) {
          const staleFlag = lane.status_note.toLowerCase().includes("stale") ? " | STALE" : "";
          console.log(
            `${lane.lane_id} | ${lane.status}${staleFlag}${lane.business_id ? ` | ${lane.business_id}` : ""} | Owner: ${lane.owner}`,
          );
          console.log(
            `  Freshness: last verified ${lane.last_verified_at ?? "never"} | threshold ${lane.verification_staleness_days}d | source ${lane.last_verification_source} | by ${lane.last_verified_by ?? "unknown"}`,
          );
          console.log(`  Required: ${lane.required_tools.join(", ") || "none"}`);
          if (lane.optional_tools.length > 0) {
            console.log(`  Optional: ${lane.optional_tools.join(", ")}`);
          }
          console.log(`  Note: ${lane.status_note}`);
        }
      });
      return;
    }

    case "refresh-lane-verification": {
      const laneId = getFlag(args, "lane");
      const group = getFlag(args, "group");
      const source = getFlag(args, "source");
      const actor = getFlag(args, "actor");

      if (
        group &&
        group !== "core" &&
        group !== "dominion" &&
        group !== "wrenchready" &&
        group !== "all"
      ) {
        throw new Error('Invalid --group. Use core, dominion, wrenchready, or all.');
      }
      if (
        source &&
        source !== "manual" &&
        source !== "system" &&
        source !== "inferred"
      ) {
        throw new Error('Invalid --source. Use manual, system, or inferred.');
      }

      const lanes = await withDatabase(config, async (db) => {
        return refreshLaneVerification(db, {
          laneId,
          group: group as "core" | "dominion" | "wrenchready" | "all" | undefined,
          source: source as "manual" | "system" | "inferred" | undefined,
          actor,
        });
      });

      console.log(JSON.stringify(lanes, null, 2));
      return;
    }

    case "list-review-debts": {
      await withDatabase(config, async (db) => {
        const { syncSummary, backfilledCount, chatSyncHealth, delegationBoundaryHealth } = await prepareOperatorState(
          db,
          config,
          "list-review-debts",
        );
        const debts = listReviewDebts(db);
        if (debts.length === 0) {
          printChatSyncSummary(syncSummary);
          printChatSyncHealth(chatSyncHealth);
          printDelegationBoundaryHealth(delegationBoundaryHealth);
          if (backfilledCount > 0) {
            console.log(`Backfilled legacy review debt: ${backfilledCount}`);
          }
          console.log("No review debt tracked.");
          return;
        }

        printChatSyncSummary(syncSummary);
        printChatSyncHealth(chatSyncHealth);
        printDelegationBoundaryHealth(delegationBoundaryHealth);
        if (backfilledCount > 0) {
          console.log(`Backfilled legacy review debt: ${backfilledCount}`);
        }
        const debtSummary = summarizeReviewDebts(debts);
        console.log(
          `Open review debt: ${debtSummary.totalOpen} | pending ${debtSummary.pending} | ready ${debtSummary.ready} | incomplete ${debtSummary.incomplete} | backfilled ${debtSummary.backfilled}`,
        );
        for (const bucket of debtSummary.byAgeBucket) {
          console.log(`Age ${bucket.bucket}: ${bucket.total} total | pending ${bucket.pending} | ready ${bucket.ready}`);
        }
        for (const group of debtSummary.byBusiness) {
          console.log(`Business ${group.businessId ?? "shared"}: ${group.total} total | pending ${group.pending} | ready ${group.ready}`);
        }
        for (const group of debtSummary.byOwner) {
          console.log(`Owner ${group.owner}: ${group.total} total | pending ${group.pending} | ready ${group.ready}`);
        }
        for (const group of debtSummary.bySourceType) {
          console.log(`Source ${group.sourceType}: ${group.total} total | pending ${group.pending} | ready ${group.ready}`);
        }

        for (const debt of debts) {
          console.log(
            `${debt.linked_runtime_ref} | ${debt.status} | ${debt.owner} | ${debt.business_id ?? "shared"} | ${debt.source_tool} | ${debt.created_at}`,
          );
          console.log(`  ${debt.change_under_review}`);
          console.log(
            `  Outcome: ${debt.intended_business_outcome} | metric ${debt.primary_metric} | direction ${debt.expected_direction} | delta ${debt.minimum_meaningful_delta}`,
          );
          if (debt.comparison_window) {
            console.log(`  Window: ${debt.comparison_window}`);
          }
          if (debt.risk_trust_compliance_notes) {
            console.log(`  Risk/trust/compliance: ${debt.risk_trust_compliance_notes}`);
          }
          if (!debt.metadata_complete) {
            console.log(`  Incomplete metadata: ${debt.incomplete_reason ?? "reason not captured"}`);
          }
          if (debt.backfilled) {
            console.log("  Backfilled from legacy review-required artifact.");
          }
        }
      });
      return;
    }

    case "list-benchmark-cases": {
      await withDatabase(config, async (db) => {
        const cases = listBenchmarkCases(db);
        if (cases.length === 0) {
          console.log("No benchmark cases configured.");
          return;
        }

        for (const benchmarkCase of cases) {
          console.log(
            `${benchmarkCase.id} | ${benchmarkCase.task_type} | lane ${benchmarkCase.expected_lane} | approval ${benchmarkCase.human_approval_expected ? "required" : "not-required"} | fallback ${benchmarkCase.fallback_expected ? "expected" : "not-expected"}`,
          );
          console.log(`  Scenario: ${benchmarkCase.scenario}`);
          console.log(`  Pass: ${benchmarkCase.good_outcome}`);
          console.log(`  Fail: ${benchmarkCase.failure_outcome}`);
        }
      });
      return;
    }

    case "list-benchmark-failures": {
      await withDatabase(config, async (db) => {
        const failures = listBenchmarkFailureLibrary(db);
        if (failures.length === 0) {
          console.log("No benchmark failure classes configured.");
          return;
        }

        for (const failure of failures) {
          console.log(`${failure.id} | severity ${failure.severity}`);
          console.log(`  ${failure.definition}`);
          console.log(`  Detection: ${failure.detection_rule}`);
        }
      });
      return;
    }

    case "benchmark-template": {
      const filePath = getFlag(args, "path");
      const contenderType = getFlag(args, "contender-type");
      const contenderName = getFlag(args, "name");
      const changeLever = getFlag(args, "change-lever");
      const changeNote = getFlag(args, "change-note");
      const compareToRunId = getFlag(args, "compare-to");
      const runLabel = getFlag(args, "label");

      if (!filePath || !contenderType || !contenderName) {
        throw new Error(
          "Missing required fields. Use --path, --contender-type, and --name.",
        );
      }
      if (contenderType !== "champion" && contenderType !== "challenger") {
        throw new Error('Invalid --contender-type. Use champion or challenger.');
      }

      const resolvedPath = resolveKernelPath(config, filePath);
      await withDatabase(config, async (db) => {
        const template = buildBenchmarkTemplate(db, {
          contenderType,
          contenderName,
          changeLever: changeLever as
            | "prompt"
            | "routing"
            | "model_tier"
            | "memory_rule"
            | "review_format"
            | "tool_selection"
            | undefined,
          changeNote,
          compareToRunId,
          runLabel,
        });
        await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
        await fs.writeFile(resolvedPath, `${JSON.stringify(template, null, 2)}\n`, "utf8");
      });

      console.log(`Wrote benchmark template: ${resolvedPath}`);
      return;
    }

    case "run-benchmarks": {
      const inputPath = getFlag(args, "input");
      const compareToRunId = getFlag(args, "compare-to");

      if (!inputPath) {
        throw new Error("Missing --input for run-benchmarks.");
      }

      const resolvedInputPath = resolveKernelPath(config, inputPath);
      const raw = await fs.readFile(resolvedInputPath, "utf8");
      const payload = JSON.parse(raw) as Parameters<typeof runBenchmarkEvaluation>[1];
      if (compareToRunId) {
        payload.compareToRunId = compareToRunId;
      }

      await withDatabase(config, async (db) => {
        const result = runBenchmarkEvaluation(db, payload);
        console.log(
          `Benchmark run: ${result.run.id} | ${result.run.run_label} | ${result.run.contender_type}:${result.run.contender_name}`,
        );
        if (result.run.change_lever) {
          console.log(`Changed lever: ${result.run.change_lever}`);
        }
        if (result.baseline) {
          console.log(
            `Baseline: ${result.baseline.id} | ${result.baseline.run_label} | score ${result.baseline.average_score} | pass ${result.baseline.pass_count}/${result.baseline.case_count}`,
          );
        } else {
          console.log("Baseline: none");
        }
        console.log(
          `Score: ${result.scoreSummary.averageScore} | pass ${result.scoreSummary.passCount}/${result.scoreSummary.caseCount} | regressions ${result.scoreSummary.regressionCount} | critical ${result.scoreSummary.criticalRegressionCount}`,
        );
        if (result.scoreSummary.scoreDelta !== null) {
          console.log(
            `Delta vs baseline: score ${result.scoreSummary.scoreDelta >= 0 ? "+" : ""}${result.scoreSummary.scoreDelta} | pass ${result.scoreSummary.passDelta}`,
          );
        }
        console.log(`Promotion decision: ${result.run.promotion_decision}`);
        if (result.scoreSummary.failureClassCounts.length > 0) {
          console.log("Top failure classes:");
          for (const item of result.scoreSummary.failureClassCounts.slice(0, 6)) {
            console.log(`- ${item.failureClass}: ${item.count}`);
          }
        }
      });
      return;
    }

    case "list-benchmark-runs": {
      const limit = parseNumberFlag(args, "limit") ?? 20;
      await withDatabase(config, async (db) => {
        const runs = listBenchmarkRuns(db, limit);
        if (runs.length === 0) {
          console.log("No benchmark runs logged yet.");
          return;
        }
        for (const run of runs) {
          console.log(
            `${run.id} | ${run.created_at} | ${run.run_label} | ${run.contender_type}:${run.contender_name} | score ${run.average_score} | pass ${run.pass_count}/${run.case_count} | regressions ${run.regression_count} | decision ${run.promotion_decision}`,
          );
        }
      });
      return;
    }

    case "compare-benchmark-runs": {
      const baselineRunId = getFlag(args, "baseline");
      const candidateRunId = getFlag(args, "candidate");
      if (!baselineRunId || !candidateRunId) {
        throw new Error("Missing --baseline or --candidate for compare-benchmark-runs.");
      }
      await withDatabase(config, async (db) => {
        const comparison = compareBenchmarkRuns(db, baselineRunId, candidateRunId);
        console.log(
          `Baseline: ${comparison.baseline.run_label} (${comparison.baseline.id}) | score ${comparison.baseline.average_score} | pass ${comparison.baseline.pass_count}/${comparison.baseline.case_count}`,
        );
        console.log(
          `Candidate: ${comparison.candidate.run_label} (${comparison.candidate.id}) | score ${comparison.candidate.average_score} | pass ${comparison.candidate.pass_count}/${comparison.candidate.case_count}`,
        );
        console.log(
          `Delta: score ${comparison.scoreDelta >= 0 ? "+" : ""}${comparison.scoreDelta} | pass ${comparison.passDelta} | regressions ${comparison.regressionDelta} | critical ${comparison.criticalRegressionDelta}`,
        );
        console.log(
          `Improved cases: ${comparison.improvedCases.length > 0 ? comparison.improvedCases.join(", ") : "none"}`,
        );
        console.log(
          `Regressed cases: ${comparison.regressedCases.length > 0 ? comparison.regressedCases.join(", ") : "none"}`,
        );
        console.log(
          `New failure classes: ${
            comparison.newFailureClasses.length > 0
              ? comparison.newFailureClasses.join(", ")
              : "none"
          }`,
        );
        console.log(
          `Resolved failure classes: ${
            comparison.resolvedFailureClasses.length > 0
              ? comparison.resolvedFailureClasses.join(", ")
              : "none"
          }`,
        );
      });
      return;
    }

    case "weekly-benchmark-review": {
      const lookbackDays = parseNumberFlag(args, "days") ?? 7;
      const report = await withDatabase(config, async (db) => {
        return generateAndStoreWeeklyBenchmarkReview(db, { lookbackDays });
      });
      console.log(report);
      return;
    }

    case "seed-prompt-registry": {
      await withDatabase(config, async (db) => {
        ensurePromptRegistry(db);
      });
      console.log("Prompt registry seeded.");
      return;
    }

    case "list-prompt-templates": {
      const role = getFlag(args, "role");
      await withDatabase(config, async (db) => {
        ensurePromptRegistry(db);
        const templates = listPromptTemplates(db, role);
        if (templates.length === 0) {
          console.log("No prompt templates found.");
          return;
        }

        for (const template of templates) {
          console.log(
            `${template.role} | ${template.template_name} | ${template.version} | tokens ${template.max_output_tokens} | active ${template.active ? "yes" : "no"}`,
          );
          console.log(`  ${template.system_prompt}`);
          if (template.output_schema_hint) {
            console.log(`  Schema: ${template.output_schema_hint}`);
          }
        }
      });
      return;
    }

    case "list-task-policies": {
      const policies = listTaskPolicies();
      console.log(JSON.stringify(policies, null, 2));
      return;
    }

    case "layered-orchestration-template": {
      const filePath = getFlag(args, "path");
      if (!filePath) {
        throw new Error("Missing --path for layered-orchestration-template.");
      }
      const resolvedPath = resolveKernelPath(config, filePath);
      const template = buildLayeredRunTemplate();
      await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
      await fs.writeFile(resolvedPath, `${JSON.stringify(template, null, 2)}\n`, "utf8");
      console.log(`Wrote layered orchestration template: ${resolvedPath}`);
      return;
    }

    case "run-layered-orchestration": {
      const inputPath = getFlag(args, "input");
      if (!inputPath) {
        throw new Error("Missing --input for run-layered-orchestration.");
      }
      const resolvedInputPath = resolveKernelPath(config, inputPath);
      const raw = await fs.readFile(resolvedInputPath, "utf8");
      const payload = JSON.parse(raw) as LayeredRunInput;

      const providerOverride = getFlag(args, "provider");
      const queueNonUrgentOverride = parseBooleanFlag(args, "queue-non-urgent");
      const reviewerConcurrencyOverride = parseNumberFlag(args, "reviewer-concurrency");

      payload.options = payload.options || {};
      if (providerOverride) {
        if (providerOverride !== "mock" && providerOverride !== "openai") {
          throw new Error('Invalid --provider. Use "mock" or "openai".');
        }
        payload.options.provider = providerOverride;
      }
      if (queueNonUrgentOverride !== undefined) {
        payload.options.queue_non_urgent = queueNonUrgentOverride;
      }
      if (reviewerConcurrencyOverride !== undefined) {
        payload.options.reviewer_concurrency_override = reviewerConcurrencyOverride;
      }

      const result = await withDatabase(config, async (db) => {
        ensurePromptRegistry(db);
        return runLayeredOrchestration(db, config, payload);
      });

      console.log(
        `Layered run: ${result.run_label} | provider ${result.provider} | priority ${result.priority}`,
      );
      console.log(
        `Jobs: reviewers ${result.reviewer_jobs.length} | ceo ${result.ceo_jobs.length} | chairman ${result.chairman_job ? 1 : 0}`,
      );
      console.log(
        `Metrics: input_tokens ${result.metrics.input_tokens} | output_tokens ${result.metrics.output_tokens} | cost_est $${result.metrics.estimated_cost_usd.toFixed(4)} | retries ${result.metrics.retries} | rate_limits ${result.metrics.rate_limit_errors} | queued ${result.metrics.queued_jobs} | failed ${result.metrics.failed_jobs}`,
      );
      if (result.chairman_output) {
        console.log(`Chairman summary: ${result.chairman_output.summary}`);
      }
      return;
    }

    case "list-orchestration-jobs": {
      const runLabel = getFlag(args, "run-label");
      const limit = parseNumberFlag(args, "limit") ?? 30;
      await withDatabase(config, async (db) => {
        const jobs = listOrchestrationJobs(db, {
          run_label: runLabel,
          limit,
        });
        if (jobs.length === 0) {
          console.log("No orchestration jobs logged.");
          return;
        }
        for (const job of jobs) {
          console.log(
            `${job.id} | ${job.run_label} | ${job.layer}/${job.task_class} | ${job.status} | ${job.model_name} | retries ${job.retry_count} | rate_limits ${job.rate_limit_error_count}`,
          );
          console.log(
            `  Tokens: in ${job.input_token_estimate} / out ${job.output_token_count} | cost_est $${job.estimated_cost_usd.toFixed(4)} | latency ${job.latency_ms}ms`,
          );
          if (job.error_code || job.error_message) {
            console.log(`  Error: ${job.error_code ?? "unknown"} | ${job.error_message ?? ""}`);
          }
        }
      });
      return;
    }

    case "list-orchestration-outputs": {
      const jobId = getFlag(args, "job");
      const limit = parseNumberFlag(args, "limit") ?? 30;
      await withDatabase(config, async (db) => {
        const outputs = listOrchestrationOutputs(db, {
          job_id: jobId,
          limit,
        });
        if (outputs.length === 0) {
          console.log("No orchestration outputs logged.");
          return;
        }
        for (const output of outputs) {
          console.log(`${output.id} | job ${output.job_id} | schema ${output.output_schema}`);
          console.log(`  ${output.compact_summary}`);
        }
      });
      return;
    }

    case "sync-chat-actions": {
      const summary = await withDatabase(config, async (db) => {
        noteKernelSelfCheck(db, "sync-chat-actions");
        return syncChatActionsToKernel(db, config);
      });

      console.log(JSON.stringify(summary, null, 2));
      return;
    }

    case "list-chat-sync-health": {
      await withDatabase(config, async (db) => {
        const { syncSummary, backfilledCount, chatSyncHealth, delegationBoundaryHealth } = await prepareOperatorState(
          db,
          config,
          "list-chat-sync-health",
        );
        printChatSyncSummary(syncSummary);
        printChatSyncHealth(chatSyncHealth);
        printDelegationBoundaryHealth(delegationBoundaryHealth);
        if (backfilledCount > 0) {
          console.log(`Backfilled legacy review debt: ${backfilledCount}`);
        }
        if (chatSyncHealth.nextActions.length > 0) {
          console.log("Bridge next actions:");
          for (const action of chatSyncHealth.nextActions) {
            console.log(`- ${action}`);
          }
        }
      });
      return;
    }

    case "list-delegation-boundary-health": {
      await withDatabase(config, async (db) => {
        const { syncSummary, delegationBoundaryHealth } = await prepareOperatorState(
          db,
          config,
          "list-delegation-boundary-health",
        );
        printChatSyncSummary(syncSummary);
        printDelegationBoundaryHealth(delegationBoundaryHealth);
      });
      return;
    }

    case "list-doc-governance": {
      const report = await inspectDocumentGovernance(config);
      printDocumentGovernance(report);
      if (report.nextActions.length > 0) {
        console.log("Document governance next actions:");
        for (const action of report.nextActions) {
          console.log(`- ${action}`);
        }
      }
      return;
    }

    case "verify-delegation-boundary": {
      const refreshSource = parseBooleanFlag(args, "refresh-source") ?? false;
      await withDatabase(config, async (db) => {
        const result = await verifyDelegationBoundaryEvidence(db, config, {
          refreshSource,
        });
        printDelegationBoundaryCheck(result);
      });
      return;
    }

    case "confirm-delegation-boundary": {
      const jobRef = getFlag(args, "job-ref");
      const jobId = parseNumberFlag(args, "job-id");
      const status = getFlag(args, "status");
      const actor = getFlag(args, "actor");
      const note = getFlag(args, "note");

      if (
        (jobRef === undefined && jobId === undefined) ||
        !status ||
        !actor ||
        !note
      ) {
        throw new Error(
          "Missing required confirmation fields. Use --job-ref or --job-id, plus --status, --actor, and --note.",
        );
      }
      if (
        status !== "confirmed_good" &&
        status !== "confirmed_waiting" &&
        status !== "confirmed_failed"
      ) {
        throw new Error(
          'Invalid --status. Use confirmed_good, confirmed_waiting, or confirmed_failed.',
        );
      }

      await withDatabase(config, async (db) => {
        const result = await confirmDelegationBoundary(db, config, {
          jobRef,
          jobId,
          status,
          actor,
          note,
        });
        console.log(JSON.stringify(result.confirmation, null, 2));
        printChatSyncSummary(result.syncSummary);
        const boundaryHealth = await inspectDelegationBoundaryHealth(
          db,
          config,
          result.syncSummary,
        );
        printDelegationBoundaryHealth(boundaryHealth);
      });
      return;
    }

    case "list-outcome-reviews": {
      await withDatabase(config, async (db) => {
        const reviews = listOutcomeReviews(db, 20);
        if (reviews.length === 0) {
          console.log("No outcome reviews logged yet.");
          return;
        }

        for (const review of reviews) {
          console.log(
            `${review.id} | ${review.linked_runtime_ref} | ${review.final_verdict} | ${review.primary_metric}: ${review.baseline_value} -> ${review.observed_value}`,
          );
        }
      });
      return;
    }

    case "create-run": {
      const businessId = parseNullableBusinessId(getFlag(args, "business"));
      const runType = getFlag(args, "run-type");
      const status = parseRunStatus(getFlag(args, "status"));
      const notes = getFlag(args, "notes") || "";
      const completedAt = getFlag(args, "completed-at") || null;
      const reviewRequiredFlag = parseBooleanFlag(args, "review-required");

      if (!runType) {
        throw new Error("Missing --run-type for create-run.");
      }

      const reviewRequired = isReviewRequiredRunType(runType) || reviewRequiredFlag === true;
      const reviewDebt = parseReviewDebtMetadata(args, {
        reviewRequired,
        defaultChangeUnderReview: `${runType} run`,
        defaultOwner: defaultOwnerForBusiness(businessId),
      });

      const record = await withDatabase(config, async (db) => {
        assertBusinessExists(db, businessId);
        return createRun(db, {
          runType,
          businessId,
          status,
          reviewRequired,
          reviewDebt,
          notes,
          completedAt,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "complete-run": {
      const id = getFlag(args, "id");
      const notes = getFlag(args, "notes");

      if (!id) {
        throw new Error("Missing --id for complete-run.");
      }

      const record = await withDatabase(config, async (db) => {
        assertRunExists(db, id);
        return updateRun(db, {
          id,
          status: "completed",
          notes,
          completedAt: new Date().toISOString(),
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "update-run-status": {
      const id = getFlag(args, "id");
      const status = parseRunStatus(getFlag(args, "status"), "open");
      const notes = getFlag(args, "notes");

      if (!id) {
        throw new Error("Missing --id for update-run-status.");
      }

      const record = await withDatabase(config, async (db) => {
        assertRunExists(db, id);
        return updateRun(db, {
          id,
          status,
          notes,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "log-decision": {
      const businessId = parseNullableBusinessId(getFlag(args, "business"));
      const title = getFlag(args, "title");
      const summary = getFlag(args, "summary");
      const rationale = getFlag(args, "rationale");
      const status = parseDecisionStatus(getFlag(args, "status"));
      const authorityLevel = parseAuthorityLevel(getFlag(args, "authority"));
      const reviewRequiredFlag = parseBooleanFlag(args, "review-required");

      if (!title || !summary || !rationale) {
        throw new Error("Missing --title, --summary, or --rationale for log-decision.");
      }

      const reviewRequired =
        isReviewRequiredAuthority(authorityLevel) || reviewRequiredFlag === true;
      const reviewDebt = parseReviewDebtMetadata(args, {
        reviewRequired,
        defaultChangeUnderReview: title,
        defaultOwner: defaultOwnerForBusiness(businessId),
      });

      const record = await withDatabase(config, async (db) => {
        assertBusinessExists(db, businessId);
        return createDecision(db, {
          businessId,
          title,
          summary,
          status,
          authorityLevel,
          reviewRequired,
          reviewDebt,
          rationale,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "close-decision": {
      const id = getFlag(args, "id");
      const status = parseDecisionStatus(getFlag(args, "status"), "closed");
      const summary = getFlag(args, "summary");
      const rationale = getFlag(args, "rationale");

      if (!id) {
        throw new Error("Missing --id for close-decision.");
      }

      const record = await withDatabase(config, async (db) => {
        assertDecisionExists(db, id);
        return updateDecision(db, {
          id,
          status,
          summary,
          rationale,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "update-decision-status": {
      const id = getFlag(args, "id");
      const status = parseDecisionStatus(getFlag(args, "status"), "open");

      if (!id) {
        throw new Error("Missing --id for update-decision-status.");
      }

      const record = await withDatabase(config, async (db) => {
        assertDecisionExists(db, id);
        return updateDecision(db, {
          id,
          status,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "log-outcome-review": {
      const runtimeRef = getFlag(args, "runtime-ref");
      const changeUnderReview = getFlag(args, "change");
      const intendedBusinessOutcome = getFlag(args, "outcome");
      const primaryMetric = getFlag(args, "metric");
      const baselineValue = parseNumberFlag(args, "baseline");
      const observedValue = parseNumberFlag(args, "actual");
      const comparisonWindow = getFlag(args, "window");
      const owner = getFlag(args, "owner");
      const expectedDirection = parseExpectedDirection(getFlag(args, "direction"));
      const minimumMeaningfulDelta = parseNumberFlag(args, "delta");
      const riskNotes = getFlag(args, "risk-notes");
      const finalVerdict = parseFinalVerdict(getFlag(args, "verdict"));
      const reviewedAt = getFlag(args, "reviewed-at");

      if (
        !runtimeRef ||
        !changeUnderReview ||
        !intendedBusinessOutcome ||
        !primaryMetric ||
        baselineValue === undefined ||
        observedValue === undefined ||
        !comparisonWindow ||
        !owner ||
        minimumMeaningfulDelta === undefined ||
        !riskNotes
      ) {
        throw new Error(
          "Missing required outcome review fields. Use --runtime-ref, --change, --outcome, --metric, --baseline, --actual, --window, --owner, --direction, --delta, --risk-notes, and --verdict.",
        );
      }

      const record = await withDatabase(config, async (db) => {
        resolveRuntimeRef(db, runtimeRef);
        return createOutcomeReview(db, {
          linkedRuntimeRef: runtimeRef,
          changeUnderReview,
          intendedBusinessOutcome,
          primaryMetric,
          baselineValue,
          observedValue,
          comparisonWindow,
          owner,
          expectedDirection,
          minimumMeaningfulDelta,
          riskTrustComplianceNotes: riskNotes,
          finalVerdict,
          reviewedAt,
        });
      });

      console.log(JSON.stringify(record, null, 2));
      return;
    }

    case "repair-chat-job-metadata": {
      const jobId = parseNumberFlag(args, "job-id");
      const actor = getFlag(args, "actor");
      const reason = getFlag(args, "reason");
      const businessId = parseNullableBusinessId(getFlag(args, "business"));
      const owner = getFlag(args, "owner");
      const changeUnderReview = getFlag(args, "change");
      const intendedBusinessOutcome = getFlag(args, "outcome");
      const primaryMetric = getFlag(args, "metric");
      const rawDirection = getFlag(args, "direction");
      const minimumMeaningfulDelta = parseNumberFlag(args, "delta");
      const comparisonWindow = getFlag(args, "window");
      const riskTrustComplianceNotes = getFlag(args, "risk-notes");
      const laneId = getFlag(args, "lane");
      const authorityLevel = getFlag(args, "authority-level");
      const boardFeedImpact = getFlag(args, "board-feed-impact");

      if (
        jobId === undefined ||
        !actor ||
        !reason ||
        !changeUnderReview ||
        !intendedBusinessOutcome ||
        !primaryMetric ||
        !rawDirection ||
        minimumMeaningfulDelta === undefined
      ) {
        throw new Error(
          "Missing required repair fields. Use --job-id, --actor, --reason, --change, --outcome, --metric, --direction, and --delta.",
        );
      }

      const expectedDirection = parseExpectedDirection(rawDirection);
      const result = await withDatabase(config, async (db) => {
        return repairChatJobDispatchMetadata(db, config, {
          jobId,
          actor,
          reason,
          businessId,
          owner,
          changeUnderReview,
          intendedBusinessOutcome,
          primaryMetric,
          expectedDirection,
          minimumMeaningfulDelta,
          comparisonWindow,
          riskTrustComplianceNotes,
          laneId,
          authorityLevel,
          boardFeedImpact,
        });
      });

      console.log(JSON.stringify(result, null, 2));
      return;
    }

    case "daily-brief": {
      const brief = await withDatabase(config, async (db) => {
        const operatorState = await prepareOperatorState(db, config, "daily-brief");
        return generateAndStoreDailyBrief(db, operatorState);
      });

      console.log(brief);
      return;
    }

    default: {
      printHelp();
    }
  }
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown error.";
  console.error(message);
  process.exitCode = 1;
});
