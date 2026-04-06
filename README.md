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
- `create-run`
- `log-decision`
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
- `reports`

Schema lives in `schemas/al.sql`.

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

Create a run:

```bash
npm run create-run -- --run-type review --business dominion --status open --notes "Weekly operating review."
```

Log a decision:

```bash
npm run log-decision -- --business wrenchready --title "Hold service scope" --summary "Do not expand services yet." --rationale "The kernel should track decisions before it grows operating complexity." --authority human_approval_required
```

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

1. Add export commands for reports and backups.
2. Add explicit integration manifests for GitHub and business repos.
3. Add decision status updates and close-out flows.
4. Add run completion updates for closed runs.
5. Add a structured OpenAI-backed briefing or analysis command only after the kernel stays stable.
