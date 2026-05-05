# Legacy Bridge Cutover Plan

## Current Problem

Historical AL desktop access still lives under:

- `C:\Users\adamd\Desktop\dominionhomedeals\al-bridge`

That creates the wrong ownership boundary:

- AL desktop power appears to belong to a business repo
- default workspaces drift toward `dominionhomedeals`
- the bridge and the AL runtime can fall out of sync

## Cutover Rule

Desktop access ownership moves to:

- `C:\Users\adamd\Desktop\al\apps\desktop-companion`

## Cutover Stages

### Stage 1

- scaffold the runtime-owned desktop companion
- create a machine-local path registry
- align the companion with the current hosted relay endpoints
- prove the self-test lane

### Stage 2

- move heartbeat ownership from the historical bridge to the desktop companion
- move smoke and artifact responsibilities from the historical bridge to the desktop companion
- mark `dominionhomedeals/al-bridge` as legacy-only

### Stage 3

- migrate more local tools one by one:
  - Codex
  - PDF merge
  - browser review
  - media lanes

### Stage 4

- remove `dominionhomedeals` as the runtime fallback for AL desktop work

## Acceptance Bar

The cutover is only real when:

- the desktop companion can heartbeat
- the desktop companion can claim a hosted job
- the desktop companion can write a local artifact
- the hosted system can show the result truthfully
- no core AL desktop lane requires business-repo ownership
