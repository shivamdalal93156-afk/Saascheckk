-- Migration 059: Add cache_create_5m_rate_per_1m and cache_create_1h_rate_per_1m alias columns to model_pricing
ALTER TABLE public.model_pricing ADD COLUMN IF NOT EXISTS cache_create_5m_rate_per_1m NUMERIC(10, 4);
ALTER TABLE public.model_pricing ADD COLUMN IF NOT EXISTS cache_create_1h_rate_per_1m NUMERIC(10, 4);

-- Populate 5m cache write rates (input_rate * 1.25 for Anthropic, or existing cache_create_rate_per_1m)
UPDATE public.model_pricing
SET cache_create_5m_rate_per_1m = COALESCE(cache_create_rate_per_1m, input_rate_per_1m * 1.25)
WHERE cache_create_5m_rate_per_1m IS NULL;

-- Populate 1h cache write rates (input_rate * 2.0 for Anthropic, or existing cache_create_rate_1h_per_1m)
UPDATE public.model_pricing
SET cache_create_1h_rate_per_1m = COALESCE(cache_create_rate_1h_per_1m, input_rate_per_1m * 2.0)
WHERE LOWER(provider) = 'anthropic' AND cache_create_1h_rate_per_1m IS NULL;

UPDATE public.model_pricing
SET cache_create_1h_rate_per_1m = COALESCE(cache_create_rate_1h_per_1m, cache_create_rate_per_1m, input_rate_per_1m)
WHERE LOWER(provider) != 'anthropic' AND cache_create_1h_rate_per_1m IS NULL;
