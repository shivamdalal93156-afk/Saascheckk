-- Migration 047: Add peak time-of-day pricing columns to model_pricing table
-- Used for dynamic time-of-day billing (e.g. DeepSeek Peak vs Off-Peak)

ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_peak NUMERIC(10,4) NULL,
  ADD COLUMN IF NOT EXISTS output_rate_peak NUMERIC(10,4) NULL,
  ADD COLUMN IF NOT EXISTS cache_read_rate_peak NUMERIC(10,4) NULL;

-- Update DeepSeek Off-Peak base rates and Peak rates
-- Off-peak (Beijing Time 00:30-08:30 / UTC 16:30-00:30):
-- Flash: $0.22/$0.66, Cache Read: $0.022
-- Pro:   $0.66/$1.98, Cache Read: $0.066
-- Peak:
-- Flash: $0.44/$1.32, Cache Read: $0.044
-- Pro:   $1.32/$3.96, Cache Read: $0.132

UPDATE public.model_pricing
SET
  input_rate_per_1m = 0.2200,
  output_rate_per_1m = 0.6600,
  cache_read_rate_per_1m = 0.0220,
  cache_create_rate_per_1m = 0.2200,
  input_rate_peak = 0.4400,
  output_rate_peak = 1.3200,
  cache_read_rate_peak = 0.0440
WHERE model = 'deepseek-v4-flash';

UPDATE public.model_pricing
SET
  input_rate_per_1m = 0.6600,
  output_rate_per_1m = 1.9800,
  cache_read_rate_per_1m = 0.0660,
  cache_create_rate_per_1m = 0.6600,
  input_rate_peak = 1.3200,
  output_rate_peak = 3.9600,
  cache_read_rate_peak = 0.1320
WHERE model = 'deepseek-v4-pro';
