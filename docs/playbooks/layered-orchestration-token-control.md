# Layered Orchestration (Low-Token Runtime)

## Goal

Replace repeated monolithic prompt calls with bounded reviewer -> CEO -> chairman orchestration.

## Layers

1. Reviewer layer: one lane, one question, compact evidence JSON.
2. CEO layer: consume reviewer summaries only; no raw transcript pass-through.
3. Chairman layer: consume CEO summaries only; output sparse board feed and true approval items.

## Storage

- `prompt_registry`: reusable role prompts and versioning.
- `review_artifacts`: reviewer evidence and summary payloads.
- `agent_memories`: compact upward memory handoff.
- `orchestration_jobs`: dispatch, token, retry, and latency telemetry.
- `orchestration_outputs`: compact output per job.

## Token Controls

Task policy matrix is code-backed in:
- `apps/al-runtime/src/orchestration.ts`

Per task class:
- model tier + model name
- reasoning effort
- max input/output token caps
- retry limit and backoff policy
- concurrency cap by tier
- timeout
- allowed tools
- downgrade eligibility

## Rate Pressure Behavior

- exponential backoff with jitter on retriable errors
- explicit rate-limit classification
- queue non-urgent work on repeated rate-limit/timeout
- capture retries, rate-limit error count, and estimated cost per job

## Commands

- `npm run seed-prompt-registry`
- `npm run list-prompt-templates -- --role reviewer`
- `npm run list-task-policies`
- `npm run layered-orchestration-template -- --path ./.tmp/layered-orchestration-template.json`
- `npm run run-layered-orchestration -- --input ./.tmp/layered-orchestration-template.json`
- `npm run list-orchestration-jobs -- --run-label <run_label>`
- `npm run list-orchestration-outputs -- --job <job_id>`

## Migration Path

1. Keep existing monolithic call path as safety fallback.
2. Route one recurring lane into reviewer outputs first.
3. Promote to CEO synthesis using reviewer summaries only.
4. Promote chairman output to board feed once reliability stabilizes.
5. Keep benchmark and promotion gates active before widening adoption.
