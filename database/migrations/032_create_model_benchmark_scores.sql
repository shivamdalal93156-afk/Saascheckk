-- Migration 032: Create model_benchmark_scores table and seed independently-verified reference models

CREATE TABLE IF NOT EXISTS public.model_benchmark_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model TEXT NOT NULL,
  task_category TEXT NOT NULL,
  benchmark_type TEXT NOT NULL,
  benchmark_score NUMERIC(5,2) NOT NULL,
  scaffold_config TEXT,
  reasoning_effort TEXT,
  confidence_interval TEXT,
  evaluator_version TEXT,
  cost_per_1m_input NUMERIC(10,4) NOT NULL,
  cost_per_1m_output NUMERIC(10,4) NOT NULL,
  benchmark_source TEXT NOT NULL,
  benchmark_source_url TEXT NOT NULL,
  date_verified DATE NOT NULL,
  pricing_valid_until DATE,
  last_updated TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT unique_model_category_benchmark UNIQUE (model, task_category, benchmark_type)
);

CREATE INDEX IF NOT EXISTS idx_model_benchmark_cat_type
  ON public.model_benchmark_scores(task_category, benchmark_type);

-- Seed rows: 3 models across coding ('SWE-bench Pro') and reasoning ('GPQA') categories

-- 1. deepseek-v4-pro
INSERT INTO public.model_benchmark_scores 
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified)
VALUES
  ('deepseek-v4-pro', 'debugging', 'SWE-bench Pro', 52.1, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('deepseek-v4-pro', 'database', 'SWE-bench Pro', 52.1, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('deepseek-v4-pro', 'api', 'SWE-bench Pro', 52.1, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('deepseek-v4-pro', 'frontend-ui', 'SWE-bench Pro', 52.1, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('deepseek-v4-pro', 'general', 'GPQA', 72.9, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('deepseek-v4-pro', 'data-analysis', 'GPQA', 72.9, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('deepseek-v4-pro', 'document-generation', 'GPQA', 72.9, 0.4350, 0.8700, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 2. deepseek-v4-flash
INSERT INTO public.model_benchmark_scores 
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified)
VALUES
  ('deepseek-v4-flash', 'debugging', 'SWE-bench Pro', 49.1, 0.1400, 0.2800, 'BenchLM.ai model record', 'https://benchlm.ai/models/deepseek-v4-flash', '2026-08-07'),
  ('deepseek-v4-flash', 'database', 'SWE-bench Pro', 49.1, 0.1400, 0.2800, 'BenchLM.ai model record', 'https://benchlm.ai/models/deepseek-v4-flash', '2026-08-07'),
  ('deepseek-v4-flash', 'api', 'SWE-bench Pro', 49.1, 0.1400, 0.2800, 'BenchLM.ai model record', 'https://benchlm.ai/models/deepseek-v4-flash', '2026-08-07'),
  ('deepseek-v4-flash', 'frontend-ui', 'SWE-bench Pro', 49.1, 0.1400, 0.2800, 'BenchLM.ai model record', 'https://benchlm.ai/models/deepseek-v4-flash', '2026-08-07'),
  ('deepseek-v4-flash', 'general', 'GPQA', 71.2, 0.1400, 0.2800, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('deepseek-v4-flash', 'data-analysis', 'GPQA', 71.2, 0.1400, 0.2800, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('deepseek-v4-flash', 'document-generation', 'GPQA', 71.2, 0.1400, 0.2800, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 3. glm-5.2
INSERT INTO public.model_benchmark_scores 
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified)
VALUES
  ('glm-5.2', 'debugging', 'SWE-bench Pro', 62.1, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('glm-5.2', 'database', 'SWE-bench Pro', 62.1, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('glm-5.2', 'api', 'SWE-bench Pro', 62.1, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('glm-5.2', 'frontend-ui', 'SWE-bench Pro', 62.1, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/swe-bench-pro', '2026-08-07'),
  ('glm-5.2', 'general', 'GPQA', 91.2, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('glm-5.2', 'data-analysis', 'GPQA', 91.2, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07'),
  ('glm-5.2', 'document-generation', 'GPQA', 91.2, 1.4000, 4.4000, 'BenchLM.ai August 2026 leaderboard', 'https://benchlm.ai/benchmarks/gpqa', '2026-08-07')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();
