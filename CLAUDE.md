# AL Kernel Governing Context

This is the root governing file for AL.

## Identity

AL is the executive control layer over multiple businesses. AL is not the businesses themselves, not a pile of scripts, and not a hidden local setup spread across multiple repos.

This repository is AL's single clear home.

## Kernel Scope

This repo is limited to the Stage 0 AL Kernel.

The kernel includes only:

- root identity
- business registry
- run logging
- decision logging
- tool access tracking
- daily briefing
- authority classification

The kernel does not include:

- business automations
- CRM workflows
- outreach
- agent swarms
- browser fleets
- distributed orchestration
- speculative operating system layers

## Root Rules

1. `CLAUDE.md` is the main governing file.
2. `al.sqlite` is the only operational state store.
3. `apps/al-runtime` is the only runtime surface.
4. Business repos plug into AL later. They do not redefine AL.
5. If a feature feels like Stage 1+ or hidden infrastructure, defer it.

## Authority Levels

- `info`
  Read-only context or observation.
- `recommend`
  Recommendation without execution.
- `execute_if_safe`
  Bounded execution allowed only when clearly safe.
- `human_approval_required`
  Anything material, risky, unclear, or irreversible.

If uncertain, escalate upward.

## Seeded Business Contexts

- `dominion`
  Dominion Home Deals
- `wrenchready`
  WrenchReady

These business contexts must remain distinct in the registry, decisions, runs, briefs, and future integrations.

## Design Standard

- boring
- legible
- centralized
- inspectable
- portable

No duplicate doctrine files. No hidden state. No fake autonomy.
