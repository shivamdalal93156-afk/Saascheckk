-- Migration 057: Add gpt-6-astra official commercial pricing
-- Source 1: https://developers.openai.com/api/docs/models/gpt-6-astra
-- Source 2: https://developers.openai.com/api/docs/pricing
-- Standard Rates: Input $10.00/1M, Output $50.00/1M, Cached Read $1.00/1M, Cache Write $12.50/1M

INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
  cache_create_rate_1h_per_1m, lifecycle_status
)
VALUES (
  'gpt-6-astra', 'openai', 10.0000, 50.0000, 1.0000, 12.5000, 12.5000, 'live'
)
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
  cache_create_rate_1h_per_1m = EXCLUDED.cache_create_rate_1h_per_1m,
  lifecycle_status = EXCLUDED.lifecycle_status;
