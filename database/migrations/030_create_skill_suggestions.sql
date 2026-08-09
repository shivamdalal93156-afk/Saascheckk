-- Migration 030: Add developer_turn_number to prompt_logs and create skill_suggestions table
-- Purpose: Support real-time session skill recommendations after N=3 logical developer turns

-- 1. Add developer_turn_number to prompt_logs
ALTER TABLE public.prompt_logs
  ADD COLUMN IF NOT EXISTS developer_turn_number INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_prompt_logs_session_turn 
  ON public.prompt_logs(session_id, developer_turn_number);

-- 2. Create skill_suggestions table
CREATE TABLE IF NOT EXISTS public.skill_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID NOT NULL REFERENCES public.developer_keys(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  category TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  suggestion_text TEXT NOT NULL,
  turn_count INTEGER NOT NULL,
  shown_at TIMESTAMPTZ DEFAULT NOW(),
  developer_acknowledged BOOLEAN DEFAULT FALSE,
  CONSTRAINT unique_session_skill_category UNIQUE (session_id, category)
);

CREATE INDEX IF NOT EXISTS idx_skill_sug_org_dev 
  ON public.skill_suggestions(org_id, developer_key_id, shown_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_sug_session 
  ON public.skill_suggestions(session_id);

-- Enable RLS
ALTER TABLE public.skill_suggestions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS skill_suggestions_policy ON public.skill_suggestions;
CREATE POLICY skill_suggestions_policy ON public.skill_suggestions
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
