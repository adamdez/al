# AL

AL is the executive control layer for the business system, not the business apps themselves.

This repository is the portable root for AL. The goal is simple: if you copy this folder and its SQLite database, you keep AL's identity, current state, and governing structure together. Business repos, external tools, and future agents should plug into AL from the outside. They should not redefine AL or become the place where AL's memory or doctrine secretly lives.

## Portability Principle

- `CLAUDE.md` in the root is the main governing file.
- `al.sqlite` in the root is the canonical local state layer.
- `apps/al-runtime` is the runtime shell that reads and writes AL state.
- `docs/` holds human-readable context, decisions, playbooks, and business notes.
- `integrations/` is where future connectors are defined.

If this repo plus `al.sqlite` move together, AL moves intact.

## What Belongs Here

- AL identity and governing context
- board-level runtime logic
- business registry
- decision log
- run registry
- report generation
- integration contracts for GitHub, Supabase, tools, and agents

## What Does Not Belong Here

- full Dominion app code
- full WrenchReady app code
- seller outreach flows
- dialers
- marketing automation
- speculative agent swarms

Those stay in business repos or external systems and connect back into AL later.

## Folder Layout

```text
al/
  README.md
  CLAUDE.md
  .env.example
  al.sqlite                  # created locally by the runtime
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

## Local Run Flow

1. Install dependencies from the root.
2. Initialize the SQLite database.
3. Start the local runtime shell or use the CLI commands directly.
4. Create runs, log decisions, and generate the daily brief.

## Commands

From the root of this repo:

```bash
npm install
npm run db:init
npm run status
npm run run:create -- --business dominion --authority recommend --summary "Board review" --input "Check Dominion operating focus for the week."
npm run decision:log -- --business wrenchready --title "Keep service lanes fixed" --summary "Do not expand beyond the five current lanes until capacity is visible."
npm run brief:daily
npm run serve
```

The local server defaults to `http://localhost:3341`.

## How Portability Works

- The runtime discovers the AL root by finding `CLAUDE.md`.
- The database path defaults to `./al.sqlite` in the root.
- The SQL schema lives in `schemas/al.sql`.
- Docs stay in this repo so AL's human context travels with the runtime.

To move AL:

1. Stop the runtime.
2. Copy the whole `al/` folder, including `al.sqlite`.
3. Run `npm install` on the new machine.
4. Start the runtime again.

That preserves the governing file, docs, runtime shell, and database together.

## Current Foundation

Stage 0 / Stage 1 in this repo includes:

- a single portable root
- one governing file
- a minimal Node + TypeScript runtime
- one canonical SQLite database
- seeded business contexts for Dominion and WrenchReady
- a run registry
- a decision log
- a tool/access registry
- a daily brief generator stub

## Future Integration Points

- GitHub connector definitions belong in `integrations/`
- Supabase connector definitions belong in `integrations/`
- tool adapters belong in `integrations/`
- durable agent contracts belong in `agents/`
- business-specific playbooks belong in `docs/playbooks/`

## What To Build Next

1. Add OpenAI Responses API support for structured Chairman runs.
2. Attach real business repos through explicit integration contracts.
3. Add tool invocation audit trails and approval gates.
4. Add report snapshots for weekly board review and operating rhythm.
5. Add import/export and backup commands for the SQLite database.

