-- Migration 048: Insert confirmed Claude Sonnet 5 GPQA Diamond data from Artificial Analysis
-- Data points: Non-reasoning (none) = 80.00%, Max reasoning (max) = 91.00%
-- Categories: general, data-analysis, document-generation

INSERT INTO public.model_benchmark_scores (
  model,
  task_category,
  benchmark_type,
  benchmark_score,
  reasoning_effort,
  benchmark_source,
  benchmark_source_url,
  date_verified
)
VALUES
  -- General Category
  ('claude-sonnet-5', 'general', 'GPQA', 80.00, 'none', 'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22'),
  ('claude-sonnet-5', 'general', 'GPQA', 91.00, 'max',  'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22'),

  -- Data Analysis Category
  ('claude-sonnet-5', 'data-analysis', 'GPQA', 80.00, 'none', 'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22'),
  ('claude-sonnet-5', 'data-analysis', 'GPQA', 91.00, 'max',  'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22'),

  -- Document Generation Category
  ('claude-sonnet-5', 'document-generation', 'GPQA', 80.00, 'none', 'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22'),
  ('claude-sonnet-5', 'document-generation', 'GPQA', 91.00, 'max',  'Artificial Analysis', 'https://artificialanalysis.ai/models/claude-sonnet-5', '2026-08-22')

ON CONFLICT (model, task_category, benchmark_type, reasoning_effort) DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  benchmark_source = EXCLUDED.benchmark_source,
  benchmark_source_url = EXCLUDED.benchmark_source_url,
  date_verified = EXCLUDED.date_verified;
