-- Migration 055: Add cache_ttl to prompt_logs and cache_create_rate_1h_per_1m to model_pricing

-- 1. Add cache_ttl to prompt_logs for accurate TTL tracking per request
ALTER TABLE public.prompt_logs ADD COLUMN IF NOT EXISTS cache_ttl TEXT DEFAULT '5m';

-- 2. Add cache_create_rate_1h_per_1m to model_pricing for 1-hour TTL write pricing
ALTER TABLE public.model_pricing ADD COLUMN IF NOT EXISTS cache_create_rate_1h_per_1m NUMERIC(10, 4);

-- 3. Populate 1-hour cache write rates for Anthropic models (2.0x base input rate)
UPDATE public.model_pricing
SET cache_create_rate_1h_per_1m = input_rate_per_1m * 2.0
WHERE LOWER(provider) = 'anthropic';

-- 4. Populate 1-hour cache write rates for non-Anthropic models (default to standard cache create rate)
UPDATE public.model_pricing
SET cache_create_rate_1h_per_1m = COALESCE(cache_create_rate_per_1m, input_rate_per_1m)
WHERE LOWER(provider) != 'anthropic';
