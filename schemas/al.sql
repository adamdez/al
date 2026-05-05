CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  current_objective TEXT NOT NULL,
  primary_kpi TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  run_type TEXT NOT NULL,
  business_id TEXT,
  status TEXT NOT NULL,
  external_ref TEXT,
  review_required INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  authority_level TEXT NOT NULL,
  status TEXT NOT NULL,
  review_required INTEGER NOT NULL DEFAULT 0,
  rationale TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS tools (
  id TEXT PRIMARY KEY,
  tool_name TEXT NOT NULL,
  category TEXT NOT NULL,
  business_id TEXT,
  status TEXT NOT NULL,
  last_verified_at TEXT,
  verification_staleness_days INTEGER NOT NULL DEFAULT 7,
  last_verification_source TEXT NOT NULL DEFAULT 'system',
  last_verified_by TEXT,
  notes TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL,
  content TEXT NOT NULL,
  generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS delegation_boundary_checks (
  id TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL,
  project_ref TEXT NOT NULL,
  function_slug TEXT NOT NULL,
  function_status TEXT NOT NULL,
  function_version INTEGER,
  verify_jwt INTEGER,
  remote_updated_at TEXT,
  local_source_path TEXT NOT NULL,
  local_source_present INTEGER NOT NULL DEFAULT 0,
  local_source_sha256 TEXT,
  local_source_mtime TEXT,
  local_source_fresh INTEGER NOT NULL DEFAULT 0,
  contract_note_path TEXT NOT NULL,
  contract_note_present INTEGER NOT NULL DEFAULT 0,
  contract_note_sha256 TEXT,
  contract_note_mtime TEXT,
  contract_note_current INTEGER NOT NULL DEFAULT 0,
  refreshed_source INTEGER NOT NULL DEFAULT 0,
  drift_suspected INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS delegation_confirmations (
  id TEXT PRIMARY KEY,
  external_ref TEXT NOT NULL,
  job_id INTEGER NOT NULL,
  ceo_id TEXT,
  remote_status TEXT NOT NULL,
  lineage TEXT NOT NULL,
  confirmation_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outcome_reviews (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  linked_runtime_ref TEXT NOT NULL UNIQUE,
  change_under_review TEXT NOT NULL,
  intended_business_outcome TEXT NOT NULL,
  primary_metric TEXT NOT NULL,
  baseline_value REAL NOT NULL,
  observed_value REAL NOT NULL,
  comparison_window TEXT NOT NULL,
  owner TEXT NOT NULL,
  expected_direction TEXT NOT NULL,
  minimum_meaningful_delta REAL NOT NULL,
  risk_trust_compliance_notes TEXT NOT NULL,
  final_verdict TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS review_debts (
  id TEXT PRIMARY KEY,
  linked_runtime_ref TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL,
  source_tool TEXT NOT NULL DEFAULT 'unknown',
  source_id TEXT NOT NULL,
  business_id TEXT,
  owner TEXT NOT NULL,
  change_under_review TEXT NOT NULL,
  intended_business_outcome TEXT NOT NULL,
  primary_metric TEXT NOT NULL,
  expected_direction TEXT NOT NULL,
  minimum_meaningful_delta REAL NOT NULL,
  comparison_window TEXT,
  risk_trust_compliance_notes TEXT,
  status TEXT NOT NULL,
  metadata_complete INTEGER NOT NULL DEFAULT 1,
  incomplete_reason TEXT,
  backfilled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  ready_at TEXT,
  completed_at TEXT,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS lane_access_contracts (
  lane_id TEXT PRIMARY KEY,
  business_id TEXT,
  owner TEXT NOT NULL,
  source_of_truth TEXT NOT NULL,
  execution_surface TEXT NOT NULL,
  verification_path TEXT NOT NULL,
  escalation_path TEXT NOT NULL,
  required_tools TEXT NOT NULL,
  optional_tools TEXT NOT NULL,
  status TEXT NOT NULL,
  status_note TEXT NOT NULL,
  last_verified_at TEXT,
  verification_staleness_days INTEGER NOT NULL DEFAULT 7,
  last_verification_source TEXT NOT NULL DEFAULT 'system',
  last_verified_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses (id)
);

CREATE TABLE IF NOT EXISTS benchmark_cases (
  id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL,
  scenario TEXT NOT NULL,
  good_outcome TEXT NOT NULL,
  failure_outcome TEXT NOT NULL,
  expected_lane TEXT NOT NULL,
  human_approval_expected INTEGER NOT NULL DEFAULT 0,
  fallback_expected INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS benchmark_failure_library (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  definition TEXT NOT NULL,
  detection_rule TEXT NOT NULL,
  severity TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS benchmark_runs (
  id TEXT PRIMARY KEY,
  run_label TEXT NOT NULL,
  contender_type TEXT NOT NULL,
  contender_name TEXT NOT NULL,
  change_lever TEXT,
  change_note TEXT,
  compared_to_run_id TEXT,
  case_count INTEGER NOT NULL,
  pass_count INTEGER NOT NULL,
  regression_count INTEGER NOT NULL,
  critical_regression_count INTEGER NOT NULL DEFAULT 0,
  average_score REAL NOT NULL,
  promotion_decision TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS benchmark_case_results (
  id TEXT PRIMARY KEY,
  benchmark_run_id TEXT NOT NULL,
  benchmark_case_id TEXT NOT NULL,
  status TEXT NOT NULL,
  score REAL NOT NULL,
  regression INTEGER NOT NULL DEFAULT 0,
  failure_classes TEXT NOT NULL,
  notes TEXT,
  actual_lane TEXT,
  human_approval_present INTEGER,
  fallback_used INTEGER,
  task_success INTEGER NOT NULL,
  route_correctness INTEGER NOT NULL,
  blocker_precision INTEGER NOT NULL,
  review_artifact_completeness INTEGER NOT NULL,
  output_quality INTEGER NOT NULL,
  fallback_correctness INTEGER NOT NULL,
  approval_boundary_correctness INTEGER NOT NULL,
  human_interventions INTEGER NOT NULL,
  time_to_useful_seconds INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (benchmark_run_id) REFERENCES benchmark_runs (id),
  FOREIGN KEY (benchmark_case_id) REFERENCES benchmark_cases (id)
);

CREATE INDEX IF NOT EXISTS idx_benchmark_runs_created_at
  ON benchmark_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_benchmark_case_results_run
  ON benchmark_case_results (benchmark_run_id);

CREATE TABLE IF NOT EXISTS prompt_registry (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  template_name TEXT NOT NULL,
  version TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  output_schema_hint TEXT,
  max_output_tokens INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_artifacts (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  lane_id TEXT NOT NULL,
  task_class TEXT NOT NULL,
  reviewer_agent TEXT NOT NULL,
  review_question TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  confidence REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_memories (
  id TEXT PRIMARY KEY,
  agent_scope TEXT NOT NULL,
  business_id TEXT,
  lane_id TEXT,
  memory_type TEXT NOT NULL,
  salience REAL NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  source_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orchestration_jobs (
  id TEXT PRIMARY KEY,
  parent_job_id TEXT,
  run_label TEXT NOT NULL,
  layer TEXT NOT NULL,
  task_class TEXT NOT NULL,
  business_id TEXT,
  lane_id TEXT,
  agent_role TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  model_tier TEXT NOT NULL,
  model_name TEXT NOT NULL,
  reasoning_effort TEXT NOT NULL,
  max_output_tokens INTEGER NOT NULL,
  allowed_tools_json TEXT NOT NULL,
  timeout_ms INTEGER NOT NULL,
  input_token_estimate INTEGER NOT NULL DEFAULT 0,
  output_token_count INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  rate_limit_error_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS orchestration_outputs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  output_schema TEXT NOT NULL,
  compact_summary TEXT NOT NULL,
  output_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (job_id) REFERENCES orchestration_jobs (id)
);

CREATE INDEX IF NOT EXISTS idx_prompt_registry_role
  ON prompt_registry (role, template_name, active);
CREATE INDEX IF NOT EXISTS idx_review_artifacts_business_lane
  ON review_artifacts (business_id, lane_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_memories_scope
  ON agent_memories (agent_scope, business_id, lane_id, salience DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_jobs_layer
  ON orchestration_jobs (layer, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_jobs_run_label
  ON orchestration_jobs (run_label, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_outputs_job
  ON orchestration_outputs (job_id, created_at DESC);
