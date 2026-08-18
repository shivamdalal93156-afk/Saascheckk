-- Migration 036: Add reasoning_effort to unique constraint, normalize legacy data, and seed GPQA tier curves for Opus 5 and Sol

-- 1. Normalize existing non-standard free-text values to canonical enum
UPDATE public.model_benchmark_scores
SET reasoning_effort = 'high'
WHERE model = 'claude-opus-5' AND reasoning_effort = 'Adaptive Reasoning, High Effort';

UPDATE public.model_benchmark_scores
SET reasoning_effort = 'max'
WHERE model = 'gpt-5.6-sol' AND (reasoning_effort = 'Max' OR reasoning_effort ILIKE '%max%');

-- Normalize untiered/legacy rows to 'none'
UPDATE public.model_benchmark_scores
SET reasoning_effort = 'none'
WHERE reasoning_effort IS NULL OR reasoning_effort NOT IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max');

-- Set DEFAULT to 'none' and NOT NULL
ALTER TABLE public.model_benchmark_scores
  ALTER COLUMN reasoning_effort SET DEFAULT 'none',
  ALTER COLUMN reasoning_effort SET NOT NULL;

-- 2. Add CHECK constraint for canonical 7-tier enum
ALTER TABLE public.model_benchmark_scores
  DROP CONSTRAINT IF EXISTS check_reasoning_effort_enum;

ALTER TABLE public.model_benchmark_scores
  ADD CONSTRAINT check_reasoning_effort_enum
  CHECK (reasoning_effort IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));

-- 3. Replace unique constraint to include reasoning_effort
ALTER TABLE public.model_benchmark_scores
  DROP CONSTRAINT IF EXISTS unique_model_category_benchmark;

ALTER TABLE public.model_benchmark_scores
  DROP CONSTRAINT IF EXISTS unique_model_category_benchmark_effort;

ALTER TABLE public.model_benchmark_scores
  ADD CONSTRAINT unique_model_category_benchmark_effort
  UNIQUE (model, task_category, benchmark_type, reasoning_effort);

-- 4. Seed verified GPQA Diamond tier curves (Source: Artificial Analysis, August 2026)

-- 4a. claude-opus-5 across general, data-analysis, document-generation
-- Tiers: low 88.90%, medium 91.90%, high 93.70%, xhigh 93.70%, max 93.20%
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified, reasoning_effort)
VALUES
  -- general
  ('claude-opus-5', 'general', 'GPQA', 88.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('claude-opus-5', 'general', 'GPQA', 91.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('claude-opus-5', 'general', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('claude-opus-5', 'general', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('claude-opus-5', 'general', 'GPQA', 93.20, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max'),

  -- data-analysis
  ('claude-opus-5', 'data-analysis', 'GPQA', 88.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('claude-opus-5', 'data-analysis', 'GPQA', 91.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('claude-opus-5', 'data-analysis', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('claude-opus-5', 'data-analysis', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('claude-opus-5', 'data-analysis', 'GPQA', 93.20, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max'),

  -- document-generation
  ('claude-opus-5', 'document-generation', 'GPQA', 88.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('claude-opus-5', 'document-generation', 'GPQA', 91.90, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('claude-opus-5', 'document-generation', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('claude-opus-5', 'document-generation', 'GPQA', 93.70, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('claude-opus-5', 'document-generation', 'GPQA', 93.20, 5.0000, 25.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max')
ON CONFLICT (model, task_category, benchmark_type, reasoning_effort) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 4b. gpt-5.6-sol across general, data-analysis, document-generation
-- Tiers: low 90.10%, medium 92.60%, high 92.80%, xhigh 93.10%, max 94.10%
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified, reasoning_effort)
VALUES
  -- general
  ('gpt-5.6-sol', 'general', 'GPQA', 90.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('gpt-5.6-sol', 'general', 'GPQA', 92.60, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('gpt-5.6-sol', 'general', 'GPQA', 92.80, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('gpt-5.6-sol', 'general', 'GPQA', 93.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('gpt-5.6-sol', 'general', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max'),

  -- data-analysis
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 90.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 92.60, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 92.80, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 93.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('gpt-5.6-sol', 'data-analysis', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max'),

  -- document-generation
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 90.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'low'),
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 92.60, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'medium'),
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 92.80, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'high'),
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 93.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'xhigh'),
  ('gpt-5.6-sol', 'document-generation', 'GPQA', 94.10, 5.0000, 30.0000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07', 'max')
ON CONFLICT (model, task_category, benchmark_type, reasoning_effort) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();
