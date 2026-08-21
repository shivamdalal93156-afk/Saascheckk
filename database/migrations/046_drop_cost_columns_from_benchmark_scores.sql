-- Migration 046: Drop redundant cost columns from model_benchmark_scores
-- Rates are now consolidated in public.model_pricing and served via modelPricingService.js

ALTER TABLE public.model_benchmark_scores
  DROP COLUMN IF EXISTS cost_per_1m_input,
  DROP COLUMN IF EXISTS cost_per_1m_output;
