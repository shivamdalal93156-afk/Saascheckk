-- Migration 033: Add claude-sonnet-5, claude-opus-5, and gpt-5.6-sol to model_benchmark_scores

-- 1. claude-sonnet-5 (Coding categories ONLY; SWE-bench Pro score 63.2%, promotional rate valid until 2026-08-31)
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified, pricing_valid_until)
VALUES
  ('claude-sonnet-5', 'debugging', 'SWE-bench Pro', 63.20, 2.0000, 10.0000, 'BenchLM.ai August 2026 leaderboard, provider-exact evidence (not neutral SEAL harness)', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', '2026-08-31'),
  ('claude-sonnet-5', 'database', 'SWE-bench Pro', 63.20, 2.0000, 10.0000, 'BenchLM.ai August 2026 leaderboard, provider-exact evidence (not neutral SEAL harness)', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', '2026-08-31'),
  ('claude-sonnet-5', 'api', 'SWE-bench Pro', 63.20, 2.0000, 10.0000, 'BenchLM.ai August 2026 leaderboard, provider-exact evidence (not neutral SEAL harness)', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', '2026-08-31'),
  ('claude-sonnet-5', 'frontend-ui', 'SWE-bench Pro', 63.20, 2.0000, 10.0000, 'BenchLM.ai August 2026 leaderboard, provider-exact evidence (not neutral SEAL harness)', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', '2026-08-31')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  pricing_valid_until = EXCLUDED.pricing_valid_until,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 2. claude-opus-5 (Coding categories on SWE-bench Pro, Reasoning categories on GPQA)
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified, reasoning_effort)
VALUES
  ('claude-opus-5', 'debugging', 'SWE-bench Pro', 79.20, 5.0000, 25.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('claude-opus-5', 'database', 'SWE-bench Pro', 79.20, 5.0000, 25.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('claude-opus-5', 'api', 'SWE-bench Pro', 79.20, 5.0000, 25.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('claude-opus-5', 'frontend-ui', 'SWE-bench Pro', 79.20, 5.0000, 25.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('claude-opus-5', 'general', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Adaptive Reasoning, High Effort'),
  ('claude-opus-5', 'data-analysis', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Adaptive Reasoning, High Effort'),
  ('claude-opus-5', 'document-generation', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Adaptive Reasoning, High Effort')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  reasoning_effort = EXCLUDED.reasoning_effort,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 3. gpt-5.6-sol (Coding categories on SWE-bench Pro, Reasoning categories on GPQA)
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified, reasoning_effort)
VALUES
  ('gpt-5.6-sol', 'debugging', 'SWE-bench Pro', 64.60, 5.0000, 30.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('gpt-5.6-sol', 'database', 'SWE-bench Pro', 64.60, 5.0000, 30.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('gpt-5.6-sol', 'api', 'SWE-bench Pro', 64.60, 5.0000, 30.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('gpt-5.6-sol', 'frontend-ui', 'SWE-bench Pro', 64.60, 5.0000, 30.0000, 'BenchLM.ai August 2026 leaderboard, scaffold unspecified', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07', NULL),
  ('gpt-5.6-sol', 'general', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Max'),
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Max'),
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'Max')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  reasoning_effort = EXCLUDED.reasoning_effort,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();
