-- Migration 060: Canonicalize 1-hour cache write rate column to cache_create_1h_rate_per_1m
-- 1. Ensure any non-null cache_create_rate_1h_per_1m is backfilled into canonical cache_create_1h_rate_per_1m
UPDATE public.model_pricing
SET cache_create_1h_rate_per_1m = COALESCE(cache_create_1h_rate_per_1m, cache_create_rate_1h_per_1m)
WHERE cache_create_1h_rate_per_1m IS NULL;

-- 2. Drop the redundant column with transposed word order to eliminate schema debt and drift
ALTER TABLE public.model_pricing DROP COLUMN IF EXISTS cache_create_rate_1h_per_1m;
