# Async Delegation Contract Boundary

This file is the explicit contract record for the remote `functions/v1/al-delegate` boundary.

Last verified from deployed source: `2026-04-06`

## Contract Object

- Boundary name: `supabase-edge-function:al-delegate`
- Caller location: `C:\Users\adamd\Desktop\dominionhomedeals\src\app\api\al\chat\route.ts`
- Local caller functions:
  - `normalizeCeoId()`
  - `executeDelegation()`
- Remote target: `${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/al-delegate`
- Linked project ref: `imusghlptroddfeycpei`
- Remote function listing evidence:
  - `al-delegate`
  - status `ACTIVE`
  - version `1`
  - updated `2026-04-05 02:35:17 UTC`
- Downloaded remote source:
  - `C:\Users\adamd\Desktop\Sentinel\supabase\functions\al-delegate\index.ts`
- Evidence status: caller inspected, remote function source downloaded and inspected from the live project
- Boundary owner for future drift checks: Dez / AL systems owner
- Drift-check command:
  - `npm run verify-delegation-boundary -- --refresh-source true`
- Manual confirmation workflow:
  - `npm run confirm-delegation-boundary -- --job-ref supabase:al_job:<id> --status confirmed_waiting --actor <name> --note "<reason>"`

## Accepted IDs At The Caller

- `dominion`
- `dominion-homes`
- `wrenchready`

## Normalized IDs Sent Across The Boundary

- `dominion` -> `dominion-homes`
- `dominion-homes` -> `dominion-homes`
- `wrenchready` -> `wrenchready`

## Accepted IDs In The Deployed Remote Function

The downloaded source accepts these `ceo_id` keys:

- Active canonical:
  - `dominion-homes`
  - `wrenchready`
- Legacy supported by remote, deprecated locally:
  - `dominion-marketing`
  - `wrenchready-marketing`
  - `tina`
  - `personal`

Implication:

- `dominion-homes` is still required by the deployed remote function for Dominion.
- canonical `dominion` is not accepted remotely without local normalization.
- legacy marketing ids are still supported remotely even though the local AL caller no longer emits them.
- local caller posture is `shadow-disabled` for those legacy ids: compatibility exists remotely, doctrine does not.

## Expected Payload Shape

The deployed function requires:

```json
{
  "job_id": 123,
  "ceo_id": "dominion-homes",
  "task": "analyze the acquisitions bottleneck",
  "context": "optional freeform context"
}
```

The deployed function returns:

```json
{
  "ok": true,
  "job_id": 123
}
```

The local caller writes the corresponding `al_jobs` row before the remote call.

Remote-consumed fields:

- `job_id`
- `ceo_id`
- `task`
- `context`

Local auth header now prefers:

- `AL_DELEGATE_SECRET`
- fallback: `SUPABASE_SERVICE_ROLE_KEY`

Local-only accountability fields stored in `al_jobs.context`:

- structured dispatch metadata for review debt and kernel sync
- repair history
- runtime correlation hints

The local accountability row stores those fields when the dispatch is consequential enough to require measurable review later. They are intentionally not forwarded across the remote Edge Function boundary today.

Structured local dispatch metadata includes:

- `review_required`
- `business_id`
- `owner`
- `change_under_review`
- `intended_business_outcome`
- `primary_metric`
- `expected_direction`
- `minimum_meaningful_delta`
- `source_type`
- `source_tool`
- `runtime_ref_hint`
- optional `comparison_window`
- optional `risk_trust_compliance_notes`
- optional `actor`
- optional `lane_id`
- optional `authority_level`
- optional `board_feed_impact`

## Local Enforcement Points

- `delegate_to_ceo` tool schema in `route.ts` accepts canonical and runtime-compatible ids
- consequential `delegate_to_ceo` dispatches now fail locally if required review metadata is missing
- `normalizeCeoId()` enforces the alias layer before storage and remote invocation
- `executeDelegation()` writes `al_jobs`, calls the remote function, and now marks the local job row `error` if dispatch fails or returns an invalid response
- `C:\Users\adamd\Desktop\al\apps\al-runtime\src\chatAccountability.ts` treats `delegate_to_ceo` jobs as kernel-syncable evidence
- `syncChatActionsToKernel()` promotes locally stored dispatch metadata into kernel runs and review debt
- `verifyDelegationBoundaryEvidence()` records fresh remote evidence in the kernel
- `confirmDelegationBoundary()` records durable operator confirmation without rewriting the original remote row

## What Is Proven Local

Local, inspectable code exists in:

- `C:\Users\adamd\Desktop\dominionhomedeals\src\app\api\al\chat\route.ts`
- `C:\Users\adamd\Desktop\al-mcp-server\index.js`
- `C:\Users\adamd\Desktop\al\apps\al-runtime\`
- `C:\Users\adamd\Desktop\Sentinel\supabase\config.toml`
- `C:\Users\adamd\Desktop\Sentinel\supabase\.temp\project-ref`
- `C:\Users\adamd\Desktop\Sentinel\supabase\functions\al-delegate\index.ts`

Inspectable remote-adjacent evidence confirms:

- the linked Supabase project ref is `imusghlptroddfeycpei`
- Supabase CLI can list remote functions for the linked project
- Supabase CLI can download the deployed `al-delegate` source from the live project
- live `al_jobs` rows for `triggered_by = al_chat` are visible through the REST API
- the current canonical runtime ids observed in live rows are `dominion-homes` and `wrenchready`
- legacy residue rows still exist for `dominion-marketing`

## What Is Still Unknown

- The downloaded source proves the current deployed logic, but it does not guarantee future remote drift unless the function is re-downloaded or tracked in source control.
- The function still depends on remote OpenAI and Supabase env configuration that is not fully represented in the AL kernel.
- Structured dispatch metadata is not used by the remote function yet. It remains local-accountability-only.

## Failure Modes

- canonical `dominion` would fail remotely without local normalization
- remote auth can fail if `AL_DELEGATE_SECRET` or `SUPABASE_SERVICE_ROLE_KEY` drift
- the remote function will return `400` for missing `job_id`, `ceo_id`, or `task`
- the remote function will return `400` and mark the row `error` for unknown `ceo_id`
- the remote function can fail on OpenAI API calls and mark the row `error`
- prior to this pass, a failed remote dispatch could leave the row `pending`; the local caller now marks that path explicitly as `error`
- remote contract drift is still possible if the deployed function changes and the local downloaded copy is not refreshed
- stale canonical delegations now require explicit confirmation records instead of informal memory

## Migration Blocker

The rename from `dominion-homes` to `dominion` remains blocked because the deployed function still keys Dominion on `dominion-homes`.

## Rename Verdict

- Safe direct rename: no
- Safe current state: keep the alias layer
- Recommendation: no rename yet

## Next Safe Action

Keep the remote path, keep the alias layer, and use the drift-check plus confirmation workflow as the operating loop:

1. `npm run verify-delegation-boundary -- --refresh-source true`
2. `npm run list-delegation-boundary-health`
3. `npm run confirm-delegation-boundary ...` for stale canonical jobs only when human confirmation exists

Owner: Dez / AL systems owner

## Future Hardening

- local dispatch metadata remains authoritative for kernel accountability
- remote payload should stay narrow until the remote function is intentionally updated to consume richer metadata
- keep legacy ids remote-supported until a deliberate remote migration plan exists; do not remove them ad hoc
- if the remote function changes, re-run `npx supabase functions download al-delegate --project-ref imusghlptroddfeycpei` and diff the local copy before changing the caller contract
