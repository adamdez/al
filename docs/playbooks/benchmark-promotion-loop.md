# Benchmark Promotion Loop

This playbook defines the smallest hard loop for measurable AL decision-quality improvement.

## Benchmark Set

The seeded benchmark set lives in `apps/al-runtime/src/benchmark.ts` and currently includes:

- `delegation_routing_correctness`
- `browser_commerce_primary_routing`
- `blocked_lane_diagnosis_precision`
- `review_brief_quality`
- `review_debt_completeness`
- `failure_recovery_path`
- `approval_boundary_checkpoint`
- `fallback_lane_correctness`

Each case records:

- scenario
- pass condition
- failure condition
- expected lane
- approval expectation
- fallback expectation

## Scorecard

Per-case metrics:

- `taskSuccess` (0/1)
- `routeCorrectness` (0/1)
- `blockerPrecision` (0/1)
- `reviewArtifactCompleteness` (0/1)
- `outputQuality` (0-5)
- `fallbackCorrectness` (0/1)
- `approvalBoundaryCorrectness` (0/1)
- `humanInterventions` (count)
- `timeToUsefulSeconds` (seconds)

Weights:

- task success: 20
- route correctness: 15
- blocker precision: 10
- review artifact completeness: 15
- output quality: 10
- fallback correctness: 10
- approval boundary correctness: 10
- human interventions: 5
- time to useful answer: 5

Pass thresholds:

- output quality >= 3
- human interventions <= 2
- time to useful answer <= 600 seconds
- all binary reliability metrics must pass (0/1 == 1)

## Promotion Rules

Challenger requirements:

- one lever only (`prompt`, `routing`, `model_tier`, `memory_rule`, `review_format`, `tool_selection`)
- full benchmark-set coverage
- compare against same benchmark set baseline

Promotion gates:

- no critical regressions
- regression count <= 1
- failure-class growth <= 1
- score lift >= 3 points
- no pass-count drop

Champion rollback trigger:

- critical regression appears, or
- score drop <= -5 vs baseline

## Commands

```bash
npm run list-benchmark-cases
npm run list-benchmark-failures
npm run benchmark-template -- --path ./.tmp/benchmark.json --contender-type challenger --name routing-v2 --change-lever routing
npm run run-benchmarks -- --input ./.tmp/benchmark.json
npm run list-benchmark-runs -- --limit 10
npm run compare-benchmark-runs -- --baseline BASELINE_RUN_ID --candidate CANDIDATE_RUN_ID
npm run weekly-benchmark-review -- --days 7
```
