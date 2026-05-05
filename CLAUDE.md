# AL Kernel Repo Instructions

This file is local to `adamdez/al`.

Instruction Surface Version: `2026-04-06-control-hardening-3`

Fresh-session rule:

- If this file or the vault root instruction files change, start a fresh session before trusting the active instructions.
- Already-loaded instructions can stay stale for the life of a session.

It does not redefine AL-global doctrine, org hierarchy, authority, or business scope.

Canonical AL doctrine lives in:

- `C:\Users\adamd\Desktop\al-boreland-vault\CLAUDE.md`
- `C:\Users\adamd\Desktop\al-boreland-vault\01-Decisions\`
- `C:\Users\adamd\Desktop\al-boreland-vault\02-Doctrine\`
- `C:\Users\adamd\Desktop\al-boreland-vault\03-Businesses\`

If this repo-level file conflicts with the vault doctrine stack, the vault wins.

## Scope Of This Repo

This repo owns the Stage 0 / Stage 1 AL kernel only:

- business registry
- run registry
- decision log
- tool registry
- outcome review records
- lane access contracts
- daily brief generation
- the portable local SQLite state store

This repo is not a business app, not the chairman doctrine source, and not the place to invent new org structure.

## Local Rules

1. `al.sqlite` is the canonical runtime state store for this repo.
2. `apps/al-runtime` is the only runtime surface in this repo.
3. Prefer schema changes and CLI enforcement over more prose.
4. Keep runtime references concrete and inspectable.
5. Keep lane status and review status truthful even when they are inconvenient.
6. If a business system or remote tool is not truly attached, mark it `planned`, `provisional`, or `blocked`.
