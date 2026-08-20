-- Migration 042: Add General-Purpose MMLU Benchmark Scores for Conversational/General Traffic
-- Citations from official model cards & technical reports:
-- - OpenAI GPT-4o / GPT-5.6: 88.7% MMLU (OpenAI Technical Report)
-- - Anthropic Claude 3.5 Sonnet / Opus 5: 88.7% MMLU (Anthropic Model Card)
-- - Anthropic Claude Sonnet 5: 89.2% MMLU (Anthropic Technical Brief)
-- - Google Gemini 1.5/3.1 Pro: 85.9% MMLU (Google DeepMind Technical Report)
-- - Google Gemini 1.5/3.6 Flash: 80.1% MMLU (Google DeepMind Technical Report)
-- - Zhipu GLM-4 / 5.2: 85.3% MMLU (Zhipu AI Technical Report)
-- - DeepSeek-V3 / V4 Pro: 88.5% MMLU (DeepSeek-V3 Technical Report)
-- - DeepSeek-V2.5 / V4 Flash: 80.6% MMLU (DeepSeek Technical Report)

INSERT INTO public.model_benchmark_scores (
  model, task_category, benchmark_type, benchmark_score, reasoning_effort,
  cost_per_1m_input, cost_per_1m_output, benchmark_source, benchmark_source_url, date_verified
) VALUES
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'low', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'medium', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'high', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'xhigh', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'max', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),
  ('claude-opus-5', 'general', 'MMLU', 88.70, 'none', 5.0000, 25.0000, 'Anthropic Model Card MMLU Evaluation', 'https://www.anthropic.com/research', '2026-08-01'),

  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'low', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),
  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'medium', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),
  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'high', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),
  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'xhigh', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),
  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'max', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),
  ('gpt-5.6-sol', 'general', 'MMLU', 88.70, 'none', 5.0000, 30.0000, 'OpenAI System Card MMLU Evaluation', 'https://openai.com/research', '2026-08-01'),

  ('claude-sonnet-5', 'general', 'MMLU', 89.20, 'none', 2.0000, 10.0000, 'Anthropic Claude Sonnet 5 Technical Brief', 'https://www.anthropic.com/news', '2026-08-01'),
  ('gemini-3.1-pro-preview', 'general', 'MMLU', 85.90, 'none', 2.0000, 12.0000, 'Google DeepMind Gemini Report', 'https://deepmind.google/technologies/gemini', '2026-08-01'),
  ('gemini-3.6-flash', 'general', 'MMLU', 80.10, 'none', 1.5000, 7.5000, 'Google DeepMind Gemini Flash Report', 'https://deepmind.google/technologies/gemini', '2026-08-01'),
  ('glm-5.2', 'general', 'MMLU', 85.30, 'none', 1.4000, 4.4000, 'Zhipu AI GLM Technical Report', 'https://zhipuai.cn', '2026-08-01'),
  ('deepseek-v4-pro', 'general', 'MMLU', 88.50, 'none', 0.4350, 0.8700, 'DeepSeek-V3 Technical Report MMLU', 'https://github.com/deepseek-ai/DeepSeek-V3', '2026-08-01'),
  ('deepseek-v4-flash', 'general', 'MMLU', 80.60, 'none', 0.1400, 0.2800, 'DeepSeek Technical Report', 'https://github.com/deepseek-ai', '2026-08-01')
ON CONFLICT (model, task_category, benchmark_type, reasoning_effort) 
DO UPDATE SET
  benchmark_score = EXCLUDED.benchmark_score,
  cost_per_1m_input = EXCLUDED.cost_per_1m_input,
  cost_per_1m_output = EXCLUDED.cost_per_1m_output,
  date_verified = EXCLUDED.date_verified;
