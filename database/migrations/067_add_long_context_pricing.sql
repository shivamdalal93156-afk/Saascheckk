-- Migration 067: Add long-context pricing columns to public.model_pricing
-- Adds support for context-length tiered pricing (e.g. >272K input token tripwire)

ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS output_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_read_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_5m_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cache_create_1h_rate_long_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS long_context_threshold_tokens INTEGER DEFAULT NULL;

COMMENT ON COLUMN public.model_pricing.input_rate_long_per_1m IS 'Input rate per 1M tokens when request input exceeds long_context_threshold_tokens';
COMMENT ON COLUMN public.model_pricing.output_rate_long_per_1m IS 'Output rate per 1M tokens when request input exceeds long_context_threshold_tokens';
COMMENT ON COLUMN public.model_pricing.cache_read_rate_long_per_1m IS 'Prompt cache read rate per 1M tokens in long-context tier';
COMMENT ON COLUMN public.model_pricing.cache_create_rate_long_per_1m IS 'Prompt cache create rate per 1M tokens in long-context tier';
COMMENT ON COLUMN public.model_pricing.cache_create_5m_rate_long_per_1m IS 'Prompt cache create 5m TTL rate per 1M tokens in long-context tier';
COMMENT ON COLUMN public.model_pricing.cache_create_1h_rate_long_per_1m IS 'Prompt cache create 1h TTL rate per 1M tokens in long-context tier';
COMMENT ON COLUMN public.model_pricing.long_context_threshold_tokens IS 'Token threshold above which the full request is repriced at long-context rates (e.g. 272000)';
