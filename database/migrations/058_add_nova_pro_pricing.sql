-- Migration 058: Add Amazon Nova Pro official Bedrock commercial pricing
-- Source 1: AWS Bedrock Pricing (https://aws.amazon.com/bedrock/pricing/)
-- Source 2: AWS Generative AI Nova (https://aws.amazon.com/ai/generative-ai/nova/)
-- Text Rates: Input $0.80/1M ($0.0008/1K), Output $3.20/1M ($0.0032/1K), Cache Read $0.20/1M, Cache Write $0.80/1M

INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m, cache_create_rate_per_1m,
  cache_create_rate_1h_per_1m, lifecycle_status
)
VALUES (
  'us.amazon.nova-pro-v1:0', 'amazon', 0.8000, 3.2000, 0.2000, 0.8000, 0.8000, 'live'
)
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
  cache_create_rate_1h_per_1m = EXCLUDED.cache_create_rate_1h_per_1m,
  lifecycle_status = EXCLUDED.lifecycle_status;
