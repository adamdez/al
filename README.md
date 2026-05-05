# AL Kernel

AL is the executive control layer over multiple businesses.

This repository is the smallest real version of AL: a portable kernel. It is not a business app, not a CRM, not an automation engine, and not a speculative autonomous operating system.

The design goal is simple: AL should have one clear home and be easy to copy, move, unplug, or rebuild later. If this repository and its SQLite database move together, AL moves with them.

## What AL Is

- a centralized executive control layer
- a root identity and governing context
- a registry of businesses under AL
- a log of runs and decisions
- a simple tool access registry
- a daily brief generated from stored state

## What AL Is Not

- the Dominion business repo
- the WrenchReady business repo
- a seller outreach system
- a dialer
- a browser swarm
- an agent orchestration platform
- a full business operating system

Business-specific repos and systems should plug into AL later. They should not redefine AL.

## Portability Rule

AL stays centralized in this repo:

- `CLAUDE.md` is the main governing file
- `al.sqlite` at the root is the only operational state store
- `apps/al-runtime` is the only runtime

No hidden doctrine files. No loose JSON state. No identity buried only inside app code.

## Repository Layout

```text
/
  README.md
  CLAUDE.md
  .env.example
  /apps
    /al-runtime
  /docs
    /constitution
    /decisions
    /playbooks
    /reports
    /businesses
      /dominion
      /wrenchready
  /schemas
  /prompts
  /agents
  /integrations
  /scripts
```

## Kernel Capabilities

Stage 0 includes only these kernel layers:

- identity layer
- business registry
- run layer
- decision layer
- tool access layer
- daily briefing layer
- authority classification layer

## Runtime

The runtime is a small Node + TypeScript CLI in `apps/al-runtime`.

It supports:

- `init`
- `seed`
- `list-businesses`
- `list-tools`
- `list-lanes`
- `refresh-lane-verification`
- `list-review-debts`
- `list-benchmark-cases`
- `list-benchmark-failures`
- `benchmark-template`
- `run-benchmarks`
- `list-benchmark-runs`
- `compare-benchmark-runs`
- `weekly-benchmark-review`
- `sync-chat-actions`
- `list-outcome-reviews`
- `create-run`
- `complete-run`
- `update-run-status`
- `log-decision`
- `close-decision`
- `update-decision-status`
- `log-outcome-review`
- `daily-brief`
- `status`

There is no frontend in the kernel.

## Data Model

The kernel uses one local SQLite database only.

Tables:

- `businesses`
- `runs`
- `decisions`
- `tools`
- `review_debts`
- `outcome_reviews`
- `lane_access_contracts`
- `benchmark_cases`
- `benchmark_failure_library`
- `benchmark_runs`
- `benchmark_case_results`
- `reports`

Schema lives in `schemas/al.sql`.

The runtime applies schema bootstrap and additive migrations on command execution, so existing kernels do not depend on a remembered manual `init` after every schema extension.

## Seeded Businesses

The kernel seeds:

- Dominion Home Deals
- WrenchReady

## Authority Levels

Decisions are classified as:

- `info`
- `recommend`
- `execute_if_safe`
- `human_approval_required`

Run statuses:

- `open`
- `in_progress`
- `blocked`
- `completed`
- `cancelled`

Decision statuses:

- `open`
- `approved`
- `rejected`
- `closed`

## Local Setup

From the repo root:

```bash
npm install
npm run init
npm run seed
npm run status
npm run list-businesses
npm run list-tools
```

## Session Hygiene

If repo-local instruction files or the vault root instruction files change, start a fresh session before trusting the active instructions.

Already-loaded instructions can stay stale for the life of a session.

## Local Secret Authority

Cross-repo AL tooling should read runtime secrets from one local file:

- `./.local-secrets/al-runtime.env`

Keep that file out of git.

Minimum keys:

- `SUPABASE_URL`
- `SUPABASE_KEY`

Optional:

- `AL_VAULT_PATH`

## Exact Commands

Initialize the database:

```bash
npm run init
```

Seed businesses and tools:

```bash
npm run seed
```

List businesses:

```bash
npm run list-businesses
```

List tools:

```bash
npm run list-tools
```

List lane access contracts:

```bash
npm run list-lanes
```

Refresh lane verification timestamps:

```bash
npm run refresh-lane-verification -- --lane board-feed-executive-office
```

Batch refresh a lane group and record who verified it:

```bash
npm run refresh-lane-verification -- --group core --source manual --actor Dez
```

List explicit review debt:

```bash
npm run list-review-debts
```

List benchmark cases and failure library:

```bash
npm run list-benchmark-cases
npm run list-benchmark-failures
```

Generate a benchmark template for one challenger lever:

```bash
npm run benchmark-template -- --path ./.tmp/benchmark-routing-v2.json --contender-type challenger --name routing-v2 --change-lever routing --change-note "Prefer browser lane first"
```

Run the benchmark set and score it:

```bash
npm run run-benchmarks -- --input ./.tmp/benchmark-routing-v2.json
```

Compare challenger vs baseline directly:

```bash
npm run compare-benchmark-runs -- --baseline BASELINE_RUN_ID --candidate CANDIDATE_RUN_ID
```

Generate a weekly benchmark review summary:

```bash
npm run weekly-benchmark-review -- --days 7
```

Sync live chat accountability jobs into kernel runs:

```bash
npm run sync-chat-actions
```

Create a run:

```bash
npm run create-run -- --run-type review --business dominion --status open --notes "Weekly operating review."
```

Create a review-required run with measurable review debt:

```bash
npm run create-run -- --run-type deployment --business dominion --status completed --notes "Board routing change." --intended-outcome "Reduce founder interrupts" --metric founder_interrupts_per_week --direction decrease --delta 2
```

Complete a run:

```bash
npm run complete-run -- --id RUN_ID --notes "Completed cleanly."
```

Update run status:

```bash
npm run update-run-status -- --id RUN_ID --status in_progress --notes "Review is underway."
```

Log a decision:

```bash
npm run log-decision -- --business wrenchready --title "Hold service scope" --summary "Do not expand services yet." --rationale "The kernel should track decisions before it grows operating complexity." --authority human_approval_required
```

Log a review-required decision with measurable review debt:

```bash
npm run log-decision -- --business wrenchready --title "Tighten dispatch lane" --summary "Keep dispatch scope inside verified tools." --rationale "Lane status should stay truthful." --authority execute_if_safe --status approved --intended-outcome "Reduce avoidable dispatch failures" --metric failed_dispatches_per_week --direction decrease --delta 1
```

Close a decision:

```bash
npm run close-decision -- --id DECISION_ID --status closed --summary "Closed after review." --rationale "No further action needed."
```

Update decision status:

```bash
npm run update-decision-status -- --id DECISION_ID --status approved
```

List outcome reviews:

```bash
npm run list-outcome-reviews
```

Log a measurable outcome review:

```bash
npm run log-outcome-review -- --runtime-ref kernel:decision:DECISION_ID --change "Board-feed wording change" --outcome "Improve board-feed clarity without increasing founder interrupts" --metric founder_interrupts_per_week --baseline 12 --actual 8 --window "14d post-change" --owner "Jerry" --direction decrease --delta 2 --risk-notes "No trust or compliance issues surfaced during the test window." --verdict keep
```

## Review Debt And Lane Freshness

Review-required runs and decisions now create explicit review debt in runtime when they are created through the kernel CLI.

The deployed AL chat runtime still does not write directly into this local SQLite kernel.

Current accountability bridge:

- live chat writes remote `al_jobs`
- the kernel syncs consequential chat jobs into local `runs`
- review-required synced actions create explicit review debt
- older review-required artifacts are backfilled into explicit debt records and marked incomplete when metadata is missing

Required metadata for review-required changes:

- `--intended-outcome`
- `--metric`
- `--direction`
- `--delta`

Lane status is freshness-aware:

- a lane cannot remain `live` if its own verification is stale
- a lane cannot remain `live` if a required connected tool is stale or unverified
- lane refresh records now track source (`manual`, `system`, `inferred`) and actor
- use `npm run refresh-lane-verification -- --lane <lane-id>` or `--group <group>` after a real verification pass

Generate the daily brief:

```bash
npm run daily-brief
```

## How Portability Works

To move AL:

1. Stop editing the repo.
2. Copy the full repository folder.
3. Make sure `al.sqlite` moves with it.
4. Run `npm install` on the new machine.
5. Run kernel commands again from the new location.

That preserves AL identity, stored state, and runtime behavior together.

## Backup

For now, backing up AL means backing up:

- the repository files
- the root `al.sqlite` database

Quick backup:

1. Stop running commands against the repo.
2. Copy the whole repo folder to a backup location.
3. Confirm `al.sqlite` is included in that copy.

Database export:

- the Stage 0 export unit is the raw `al.sqlite` file itself
- copying that file is the export

## Restore

To restore AL on the same machine or a new machine:

1. Restore the repo folder.
2. Restore `al.sqlite` into the repo root.
3. Run `npm install`.
4. Use the CLI normally.

## Reset

To reset local state while preserving the code:

1. Delete `al.sqlite`.
2. Run:

```bash
npm run init
npm run seed
```

That gives you a clean kernel with only the seeded businesses and tools.

## What Belongs In AL Vs Business Repos

Belongs in AL:

- governing identity
- multi-business registry
- executive decisions
- executive runs
- measurable outcome reviews
- lane access contracts
- tool visibility
- board-style daily briefs

Belongs in business repos:

- business application code
- domain workflows
- marketing systems
- CRM logic
- operational automations

## Deferred On Purpose

These are intentionally not built in Stage 0:

- business automations
- outreach workflows
- CRM routing
- browser agents
- orchestration layers
- remote infrastructure coupling
- speculative abstractions
- web UI

## What Should Be Built Next

1. Inspect the deployed `al-delegate` function source and decide whether `dominion-homes` can be migrated.
2. Extend live chat accountability beyond `delegate_to_ceo`, `cursor_agent`, and `cowork_task` only if the added action is consequential.
3. Attach real business-system tool freshness inputs instead of relying on manual or inferred verification refreshes.
4. Add explicit integration manifests for GitHub and business repos.
5. Add export commands for reports and backups.
