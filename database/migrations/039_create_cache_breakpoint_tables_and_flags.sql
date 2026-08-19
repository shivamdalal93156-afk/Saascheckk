-- Migration 039: Create cache_breakpoint_telemetry table and add optimizer flags
-- Purpose: Support Cache-Breakpoint Optimizer for Anthropic prompt caching with strict Eval Harness gating

-- 1. Add workspace-level and key-level feature flag
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS cache_breakpoint_optimizer BOOLEAN DEFAULT FALSE;

ALTER TABLE public.developer_keys
ADD COLUMN IF NOT EXISTS cache_breakpoint_optimizer BOOLEAN DEFAULT NULL;

-- Add org_id to eval_runs for workspace-scoped eval runs
ALTER TABLE public.eval_runs
ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

-- 2. Create Cache Breakpoint Telemetry Table
CREATE TABLE IF NOT EXISTS public.cache_breakpoint_telemetry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID REFERENCES public.developer_keys(id) ON DELETE SET NULL,
  session_id TEXT NOT NULL,
  model TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'anthropic',
  breakpoints_count INTEGER DEFAULT 0,
  breakpoint_plan JSONB DEFAULT '[]'::jsonb,
  ttl_selected VARCHAR(20) DEFAULT '5m',
  cache_creation_input_tokens INTEGER DEFAULT 0,
  cache_read_input_tokens INTEGER DEFAULT 0,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  actual_cost_usd NUMERIC(10,6) DEFAULT 0.0,
  hypothetical_uncached_cost_usd NUMERIC(10,6) DEFAULT 0.0,
  cost_saved_usd NUMERIC(10,6) DEFAULT 0.0,
  time_gap_seconds INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Create Indexes for Telemetry & Dashboard rollups
CREATE INDEX IF NOT EXISTS idx_cache_break_telemetry_org_created 
  ON public.cache_breakpoint_telemetry(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cache_break_telemetry_session 
  ON public.cache_breakpoint_telemetry(session_id);

-- 4. Enable Row Level Security
ALTER TABLE public.cache_breakpoint_telemetry ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cache_breakpoint_telemetry_policy ON public.cache_breakpoint_telemetry;
CREATE POLICY cache_breakpoint_telemetry_policy ON public.cache_breakpoint_telemetry
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
