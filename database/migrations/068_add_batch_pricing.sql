-- Migration 068: Add batch pricing columns to public.model_pricing
-- Adds support for asynchronous Batch API token rates (e.g. Anthropic & OpenAI 50% batch discount)

ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS batch_input_rate_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS batch_output_rate_per_1m NUMERIC(10, 4) DEFAULT NULL;

COMMENT ON COLUMN public.model_pricing.batch_input_rate_per_1m IS 'Batch processing input token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';
COMMENT ON COLUMN public.model_pricing.batch_output_rate_per_1m IS 'Batch processing output token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';

