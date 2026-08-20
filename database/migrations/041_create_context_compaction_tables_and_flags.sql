-- Migration 041: Create context_compaction_telemetry table and add context_compaction feature flags
-- Purpose: Support Context Compaction with Model-Graded Summarization & strict Eval Harness gating

-- 1. Add workspace-level and key-level feature flags
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS context_compaction BOOLEAN DEFAULT FALSE;

ALTER TABLE public.developer_keys
ADD COLUMN IF NOT EXISTS context_compaction BOOLEAN DEFAULT NULL;

-- 2. Add context_compacted flag to prompt_logs for quality audits
ALTER TABLE public.prompt_logs
ADD COLUMN IF NOT EXISTS context_compacted BOOLEAN DEFAULT FALSE;

-- 3. Create Context Compaction Telemetry Table
CREATE TABLE IF NOT EXISTS public.context_compaction_telemetry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID REFERENCES public.developer_keys(id) ON DELETE SET NULL,
  session_id TEXT NOT NULL,
  turns_compacted INTEGER DEFAULT 0,
  original_tokens INTEGER DEFAULT 0,
  summary_tokens INTEGER DEFAULT 0,
  tokens_saved INTEGER DEFAULT 0,
  grounding_passed BOOLEAN DEFAULT FALSE,
  grounding_details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Create Indexes for Telemetry
CREATE INDEX IF NOT EXISTS idx_compaction_telemetry_org_created 
  ON public.context_compaction_telemetry(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_compaction_telemetry_session 
  ON public.context_compaction_telemetry(session_id);

CREATE INDEX IF NOT EXISTS idx_prompt_logs_compacted
  ON public.prompt_logs(org_id, context_compacted) WHERE context_compacted = true;

-- 5. Enable Row Level Security
ALTER TABLE public.context_compaction_telemetry ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS context_compaction_telemetry_policy ON public.context_compaction_telemetry;
CREATE POLICY context_compaction_telemetry_policy ON public.context_compaction_telemetry
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
