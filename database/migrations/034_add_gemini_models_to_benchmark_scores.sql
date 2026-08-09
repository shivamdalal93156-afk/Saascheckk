-- Migration 034: Add gemini-3.6-flash and gemini-3.1-pro-preview (GPQA reasoning categories ONLY) to model_benchmark_scores

-- 1. gemini-3.6-flash (General reasoning categories ONLY; GPQA score 92.8%)
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified)
VALUES
  ('gemini-3.6-flash', 'general', 'GPQA', 92.80, 1.5000, 7.5000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07'),
  ('gemini-3.6-flash', 'data-analysis', 'GPQA', 92.80, 1.5000, 7.5000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07'),
  ('gemini-3.6-flash', 'document-generation', 'GPQA', 92.80, 1.5000, 7.5000, 'Artificial Analysis GPQA Diamond leaderboard', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();

-- 2. gemini-3.1-pro-preview (General reasoning categories ONLY; GPQA score 94.3%, <=200k pricing tier; increases to $4.00/$18.00 above 200k)
INSERT INTO public.model_benchmark_scores
  (model, task_category, benchmark_type, benchmark_score, cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified)
VALUES
  ('gemini-3.1-pro-preview', 'general', 'GPQA', 94.30, 2.0000, 12.0000, 'Artificial Analysis GPQA Diamond leaderboard (<=200k token tier; pricing increases to $4.00/$18.00 above 200k input)', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07'),
  ('gemini-3.1-pro-preview', 'data-analysis', 'GPQA', 94.30, 2.0000, 12.0000, 'Artificial Analysis GPQA Diamond leaderboard (<=200k token tier; pricing increases to $4.00/$18.00 above 200k input)', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07'),
  ('gemini-3.1-pro-preview', 'document-generation', 'GPQA', 94.30, 2.0000, 12.0000, 'Artificial Analysis GPQA Diamond leaderboard (<=200k token tier; pricing increases to $4.00/$18.00 above 200k input)', 'https://artificialanalysis.ai/evaluations/gpqa-diamond', '2026-08-07')
ON CONFLICT (model, task_category, benchmark_type) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified,
  last_updated = NOW();
