-- Migration 069: Allow NULL cache rates for embedding and non-cache models in public.model_pricing
-- Embedding and certain specialized models do not support context caching.
-- Dropping NOT NULL constraints allows cache columns to be explicitly NULL rather than artificial zeroes or fallback numbers.

ALTER TABLE public.model_pricing
  ALTER COLUMN cache_read_rate_per_1m DROP NOT NULL,
  ALTER COLUMN cache_create_rate_per_1m DROP NOT NULL;

COMMENT ON COLUMN public.model_pricing.cache_read_rate_per_1m IS 'Cache read rate per 1M tokens. NULL for models that do not support context caching (e.g. embeddings).';
COMMENT ON COLUMN public.model_pricing.cache_create_rate_per_1m IS 'Cache write/create rate per 1M tokens. NULL for models that do not support context caching.';
