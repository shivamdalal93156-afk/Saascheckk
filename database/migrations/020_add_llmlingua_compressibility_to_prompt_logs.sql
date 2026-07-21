-- Migration 020: Add LLMLingua Compressibility Metrics to prompt_logs
ALTER TABLE public.prompt_logs
ADD COLUMN IF NOT EXISTS compressibility_score NUMERIC DEFAULT NULL,
ADD COLUMN IF NOT EXISTS llmlingua_savings_tokens BIGINT DEFAULT 0,
ADD COLUMN IF NOT EXISTS llmlingua_processed BOOLEAN DEFAULT FALSE;

-- Index for background batch processor to quickly find unprocessed logs
CREATE INDEX IF NOT EXISTS idx_prompt_logs_llmlingua_processed 
ON public.prompt_logs(llmlingua_processed) 
WHERE llmlingua_processed = FALSE;
