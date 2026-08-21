-- Migration 044: Update DeepSeek v4 benchmark scores to verified technical report values
-- deepseek-v4-pro: SWE-bench Pro -> 55.40%, GPQA -> 90.10%
-- deepseek-v4-flash: SWE-bench Pro -> 52.60%, GPQA -> 88.10%

-- Update deepseek-v4-pro
UPDATE public.model_benchmark_scores
SET benchmark_score = 55.40,
    benchmark_source = 'DeepSeek-V4 Technical Report (Official)',
    benchmark_source_url = 'https://github.com/deepseek-ai/DeepSeek-V4'
WHERE model = 'deepseek-v4-pro' AND benchmark_type = 'SWE-bench Pro';

UPDATE public.model_benchmark_scores
SET benchmark_score = 90.10,
    benchmark_source = 'DeepSeek-V4 Technical Report (Official)',
    benchmark_source_url = 'https://github.com/deepseek-ai/DeepSeek-V4'
WHERE model = 'deepseek-v4-pro' AND benchmark_type = 'GPQA';

-- Update deepseek-v4-flash
UPDATE public.model_benchmark_scores
SET benchmark_score = 52.60,
    benchmark_source = 'DeepSeek-V4 Technical Report (Official)',
    benchmark_source_url = 'https://github.com/deepseek-ai/DeepSeek-V4'
WHERE model = 'deepseek-v4-flash' AND benchmark_type = 'SWE-bench Pro';

UPDATE public.model_benchmark_scores
SET benchmark_score = 88.10,
    benchmark_source = 'DeepSeek-V4 Technical Report (Official)',
    benchmark_source_url = 'https://github.com/deepseek-ai/DeepSeek-V4'
WHERE model = 'deepseek-v4-flash' AND benchmark_type = 'GPQA';
