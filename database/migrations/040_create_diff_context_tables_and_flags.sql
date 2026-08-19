-- Migration 040: Create diff_context_telemetry table and add diff_context_reconstruction feature flags
-- Purpose: Support Diff-Based Context Reconstruction with strict Eval Harness gating

-- 1. Add workspace-level and key-level feature flag
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS diff_context_reconstruction BOOLEAN DEFAULT FALSE;

ALTER TABLE public.developer_keys
ADD COLUMN IF NOT EXISTS diff_context_reconstruction BOOLEAN DEFAULT NULL;

-- 2. Create Diff Context Telemetry Table
CREATE TABLE IF NOT EXISTS public.diff_context_telemetry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID REFERENCES public.developer_keys(id) ON DELETE SET NULL,
  session_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  was_diffed BOOLEAN DEFAULT FALSE,
  reconstruction_verified BOOLEAN DEFAULT FALSE,
  original_tokens INTEGER DEFAULT 0,
  diffed_tokens INTEGER DEFAULT 0,
  tokens_saved INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Create Indexes for Telemetry
CREATE INDEX IF NOT EXISTS idx_diff_telemetry_org_created 
  ON public.diff_context_telemetry(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_diff_telemetry_session 
  ON public.diff_context_telemetry(session_id);

-- 4. Enable Row Level Security
ALTER TABLE public.diff_context_telemetry ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS diff_context_telemetry_policy ON public.diff_context_telemetry;
CREATE POLICY diff_context_telemetry_policy ON public.diff_context_telemetry
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
