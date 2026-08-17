-- Migration 035: Add idx_prompt_logs_session_created index for fast session-state cache lookups
CREATE INDEX IF NOT EXISTS idx_prompt_logs_session_created
  ON public.prompt_logs (session_id, created_at DESC);
