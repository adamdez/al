# AL Desktop Companion

This app is the runtime-owned local companion for AL.

It is intentionally separate from `apps/al-runtime` so the kernel can stay stable while desktop access becomes a first-class lane.

## What It Does

- loads a machine-local allowlist from `.local-secrets/desktop-companion.paths.json`
- exposes local health and self-test endpoints
- writes smoke artifacts into `C:\Users\adamd\Desktop\al-output`
- runs local Codex CLI jobs with artifacts under `C:\Users\adamd\Desktop\al-output\codex`
- speaks the current hosted relay protocol:
  - heartbeat
  - poll
  - complete

## Commands

From `C:\Users\adamd\Desktop\al`:

```powershell
npx tsx apps/desktop-companion/src/index.ts health
npx tsx apps/desktop-companion/src/index.ts self-test
npx tsx apps/desktop-companion/src/index.ts codex-self-test
npx tsx apps/desktop-companion/src/index.ts serve
npx tsx apps/desktop-companion/src/index.ts relay-heartbeat
npx tsx apps/desktop-companion/src/index.ts relay-poll-once
npx tsx apps/desktop-companion/src/index.ts relay-loop
```

## Always-On Install

Run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File apps/desktop-companion/scripts/install-desktop-companion-task.ps1
```

The installer tries Windows Task Scheduler first. If Windows denies non-elevated task registration, it falls back to a hidden Startup shortcut in the current user's Startup folder.

## Supported Relay Requests

Supported request types:

- `desktop_companion_self_test`
- `desktop_companion_health`
- `codex_local_task`
- `codex_task`

Codex requests accept `prompt` or `task`, plus optional `cwd`, `workspace`, and `model`. `cwd` must resolve under the configured allowlist. The v1 local allowlist is `C:\Users\adamd`.
