-- Migration 050: Full pricing & model-lifecycle rebuild (August 30, 2026)
-- Reconciled against direct official provider documentation pages

-- 1. Ensure peak columns exist
ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_peak NUMERIC(10,4) NULL,
  ADD COLUMN IF NOT EXISTS output_rate_peak NUMERIC(10,4) NULL,
  ADD COLUMN IF NOT EXISTS cache_read_rate_peak NUMERIC(10,4) NULL,
  ADD COLUMN IF NOT EXISTS lifecycle_status TEXT NOT NULL DEFAULT 'live';

-- 2. Upsert official rates across all providers
INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
  input_rate_peak, output_rate_peak, cache_read_rate_peak, lifecycle_status
)
VALUES
  -- OpenAI (https://openai.com/api/pricing/)
  ('gpt-5.6-sol', 'openai', 5.0000, 30.0000, 2.5000, 5.0000, NULL, NULL, NULL, 'live'),
  ('gpt-4o', 'openai', 2.5000, 10.0000, 1.2500, 2.5000, NULL, NULL, NULL, 'live'),
  ('gpt-4o-mini', 'openai', 0.1500, 0.6000, 0.0750, 0.1500, NULL, NULL, NULL, 'live'),
  ('o3', 'openai', 2.0000, 8.0000, 1.0000, 2.0000, NULL, NULL, NULL, 'live'),
  ('o1', 'openai', 15.0000, 60.0000, 7.5000, 15.0000, NULL, NULL, NULL, 'live'),

  -- Anthropic (https://docs.anthropic.com/en/docs/about-claude/models)
  ('claude-fable-5', 'anthropic', 10.0000, 50.0000, 1.0000, 12.5000, NULL, NULL, NULL, 'live'),
  ('claude-opus-5', 'anthropic', 5.0000, 25.0000, 0.5000, 6.2500, NULL, NULL, NULL, 'live'),
  ('claude-sonnet-5', 'anthropic', 2.0000, 10.0000, 0.2000, 2.5000, NULL, NULL, NULL, 'live'),
  ('claude-haiku-4.5', 'anthropic', 1.0000, 5.0000, 0.1000, 1.2500, NULL, NULL, NULL, 'live'),
  ('claude-3-5-sonnet', 'anthropic', 3.0000, 15.0000, 0.3000, 3.7500, NULL, NULL, NULL, 'deprecated'),
  ('claude-3-5-haiku', 'anthropic', 0.8000, 4.0000, 0.0800, 1.0000, NULL, NULL, NULL, 'deprecated'),
  ('claude-3-opus', 'anthropic', 15.0000, 75.0000, 1.5000, 18.7500, NULL, NULL, NULL, 'deprecated'),
  ('claude-3-haiku', 'anthropic', 0.2500, 1.2500, 0.0250, 0.3125, NULL, NULL, NULL, 'deprecated'),

  -- Google Gemini (https://ai.google.dev/gemini-api/docs/pricing)
  ('gemini-3.1-pro-preview', 'google', 1.2500, 5.0000, 0.3125, 1.2500, NULL, NULL, NULL, 'live'),
  ('gemini-3.6-flash', 'google', 0.7500, 3.7500, 0.1875, 0.7500, NULL, NULL, NULL, 'live'),
  ('gemini-2.5-pro', 'google', 1.2500, 5.0000, 0.3125, 1.2500, NULL, NULL, NULL, 'live'),
  ('gemini-2.5-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750, NULL, NULL, NULL, 'live'),
  ('gemini-2.0-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750, NULL, NULL, NULL, 'live'),
  ('gemini-1.5-pro', 'google', 1.2500, 5.0000, 0.3125, 1.2500, NULL, NULL, NULL, 'deprecated'),
  ('gemini-1.5-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750, NULL, NULL, NULL, 'deprecated'),

  -- DeepSeek (https://api-docs.deepseek.com/quick_start/pricing)
  ('deepseek-v4-flash', 'deepseek', 0.2200, 0.6600, 0.0070, 0.2200, 0.4400, 1.3200, 0.0140, 'live'),
  ('deepseek-v4-pro', 'deepseek', 0.6600, 1.9800, 0.0220, 0.6600, 1.3200, 3.9600, 0.0440, 'live'),
  ('deepseek-v4-flash-vision-exp', 'deepseek', 0.2200, 0.6600, 0.0070, 0.2200, 0.4400, 1.3200, 0.0140, 'live'),

  -- Zhipu AI (GLM) (https://open.bigmodel.cn/pricing)
  ('glm-5.2', 'zhipu', 1.4000, 4.4000, 0.7000, 1.4000, NULL, NULL, NULL, 'live'),

  -- Modal / Moonshot Kimi (https://platform.moonshot.cn/pricing)
  ('moonshotai/kimi-k3', 'modal', 5.0000, 15.0000, 1.7500, 5.0000, NULL, NULL, NULL, 'live')
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
  input_rate_peak = EXCLUDED.input_rate_peak,
  output_rate_peak = EXCLUDED.output_rate_peak,
  cache_read_rate_peak = EXCLUDED.cache_read_rate_peak,
  lifecycle_status = EXCLUDED.lifecycle_status;
