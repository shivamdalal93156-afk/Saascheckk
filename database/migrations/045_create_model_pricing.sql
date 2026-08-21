-- Migration 045: Create model_pricing table and seed with verified rates from getModelRates()
CREATE TABLE IF NOT EXISTS public.model_pricing (
  model TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  input_rate_per_1m NUMERIC(10,4) NOT NULL,
  output_rate_per_1m NUMERIC(10,4) NOT NULL,
  cache_read_rate_per_1m NUMERIC(10,4) NOT NULL,
  cache_create_rate_per_1m NUMERIC(10,4) NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_until TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_model_pricing_provider ON public.model_pricing(provider);

-- Seed verified models and legacy models
INSERT INTO public.model_pricing (model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m)
VALUES
  -- OpenAI
  ('gpt-5.6-sol', 'openai', 5.0000, 30.0000, 2.5000, 5.0000),
  ('gpt-4o', 'openai', 2.5000, 10.0000, 1.2500, 2.5000),
  ('gpt-4o-mini', 'openai', 0.1500, 0.6000, 0.0750, 0.1500),
  ('o3', 'openai', 2.0000, 8.0000, 1.0000, 2.0000),
  ('o1', 'openai', 15.0000, 60.0000, 7.5000, 15.0000),

  -- Anthropic
  ('claude-opus-5', 'anthropic', 5.0000, 25.0000, 0.5000, 6.2500),
  ('claude-sonnet-5', 'anthropic', 2.0000, 10.0000, 0.2000, 2.5000),
  ('claude-3-5-sonnet', 'anthropic', 3.0000, 15.0000, 0.3000, 3.7500),
  ('claude-3-5-haiku', 'anthropic', 0.8000, 4.0000, 0.0800, 1.0000),
  ('claude-3-opus', 'anthropic', 15.0000, 75.0000, 1.5000, 18.7500),
  ('claude-3-haiku', 'anthropic', 0.2500, 1.2500, 0.0250, 0.3125),

  -- Google Gemini
  ('gemini-3.1-pro-preview', 'google', 1.2500, 5.0000, 0.3125, 1.2500),
  ('gemini-3.6-flash', 'google', 0.7500, 3.7500, 0.1875, 0.7500),
  ('gemini-2.5-pro', 'google', 1.2500, 5.0000, 0.3125, 1.2500),
  ('gemini-2.5-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750),
  ('gemini-2.0-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750),
  ('gemini-1.5-pro', 'google', 1.2500, 5.0000, 0.3125, 1.2500),
  ('gemini-1.5-flash', 'google', 0.0750, 0.3000, 0.0188, 0.0750),

  -- DeepSeek
  ('deepseek-v4-pro', 'deepseek', 0.4350, 0.8700, 0.0435, 0.4350),
  ('deepseek-v4-flash', 'deepseek', 0.1400, 0.2800, 0.0140, 0.1400),

  -- Zhipu AI (GLM)
  ('glm-5.2', 'zhipu', 1.4000, 4.4000, 0.7000, 1.4000),

  -- Modal / Moonshot
  ('moonshotai/kimi-k3', 'modal', 5.0000, 15.0000, 1.7500, 5.0000),
  ('kimi-k2.7-code', 'moonshot', 1.0000, 3.0000, 0.1000, 1.0000),
  ('kimi-k2.6', 'moonshot', 0.6000, 1.8000, 0.0600, 0.6000)
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m;
