-- Migration 070: Add Fast Mode Pricing to model_pricing and served_speed to prompt_logs
-- Supports Anthropic Fast Mode (2x input/output rate, multiplier on cache rates)
-- Applicable only to: claude-opus-5-5 ($8/$40), claude-opus-5 ($10/$50), claude-opus-4-8 ($10/$50)

-- 1. Add fast mode rate columns to public.model_pricing
ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS output_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL;

COMMENT ON COLUMN public.model_pricing.input_rate_fast_per_1m IS 'Fast mode input token rate per 1M tokens (e.g. Anthropic speed: "fast"). NULL if not supported.';
COMMENT ON COLUMN public.model_pricing.output_rate_fast_per_1m IS 'Fast mode output token rate per 1M tokens (e.g. Anthropic speed: "fast"). NULL if not supported.';

-- 2. Populate fast mode rates for the 3 supported Anthropic models
UPDATE public.model_pricing
SET 
  input_rate_fast_per_1m = 8.0000,
  output_rate_fast_per_1m = 40.0000
WHERE model = 'claude-opus-5-5';

UPDATE public.model_pricing
SET 
  input_rate_fast_per_1m = 10.0000,
  output_rate_fast_per_1m = 50.0000
WHERE model IN ('claude-opus-5', 'claude-opus-4.8', 'claude-opus-4-8');

-- 3. Add served_speed to prompt_logs for auditable actual served speed tracking
ALTER TABLE public.prompt_logs
  ADD COLUMN IF NOT EXISTS served_speed TEXT DEFAULT NULL;

COMMENT ON COLUMN public.prompt_logs.served_speed IS 'Actual served inference speed returned in provider response usage object (e.g. "fast" or "standard"). NULL if not reported.';
