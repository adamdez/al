# Desktop Companion Contract

## Purpose

The desktop companion is AL's runtime-owned local execution layer.

It exists so AL can be:

- controlled from the hosted web app and the phone
- truthful about desktop availability
- cleanly connected to local files and local artifacts

This contract replaces the idea that business repos should own AL desktop access.

## Canonical Home

- repo: `C:\Users\adamd\Desktop\al`
- app: `apps/desktop-companion`

The desktop companion is not owned by:

- `dominionhomedeals`
- `wrenchreadymobile-com`
- browser localStorage settings

## Core Responsibilities

- local health
- local self-test
- path allowlist enforcement
- hosted relay heartbeat
- hosted relay polling
- hosted relay completion
- local artifact creation inside approved roots

## Allowlist Authority

The companion reads its approved roots from:

- `C:\Users\adamd\Desktop\al\.local-secrets\desktop-companion.paths.json`

That file is machine-local and not versioned.

## Relay Contract

The first relay contract intentionally aligns with the existing hosted remote-bridge protocol:

1. `POST /api/al/remote-bridge/heartbeat`
2. `POST /api/al/remote-bridge/poll`
3. `POST /api/al/remote-bridge/complete`

This lets the companion replace legacy bridge ownership without forcing AL web to invent a second local protocol.

## First Supported Request Types

- `desktop_companion_self_test`
- `desktop_companion_health`

The self-test request is the first acceptance lane because it proves:

- hosted relay reachability
- desktop claim
- local allowlist load
- local file write
- completion back to hosted status

## Current Scope Boundary

Current scope does not yet include:

- Codex execution
- PDF merge
- browser automation
- media production
- legacy cowork executor replacement

Those should be added only after the self-test and artifact lane are stable.
