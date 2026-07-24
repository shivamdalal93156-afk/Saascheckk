-- Migration 022: Add waste_ledger table and cache telemetry columns to prompt_logs

-- 1. Add cache telemetry columns to prompt_logs
ALTER TABLE public.prompt_logs
ADD COLUMN IF NOT EXISTS cache_read_tokens BIGINT DEFAULT 0,
ADD COLUMN IF NOT EXISTS cache_creation_tokens BIGINT DEFAULT 0;

-- 2. Create waste_ledger table
CREATE TABLE IF NOT EXISTS public.waste_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  developer_key_id UUID REFERENCES developer_keys(id) ON DELETE CASCADE,
  project_name TEXT,
  
  -- Loop waste (Signal 1)
  loop_waste_tokens BIGINT DEFAULT 0,
  loop_waste_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Missed cache savings (Signal 2)
  missed_cache_savings_tokens BIGINT DEFAULT 0,
  missed_cache_savings_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Discarded output waste (Signal 3)
  discarded_output_tokens BIGINT DEFAULT 0,
  discarded_output_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Unused file bloat (Signal 4 - blocked placeholder)
  unused_file_bloat_tokens BIGINT DEFAULT 0,
  unused_file_bloat_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Structural overhead (Informational only)
  structural_overhead_tokens BIGINT DEFAULT 0,
  structural_overhead_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Potential optimization (LLMLingua estimates)
  potential_optimization_tokens BIGINT DEFAULT 0,
  potential_optimization_usd NUMERIC(10,6) DEFAULT 0,
  
  -- Session termination status (Signal 5)
  session_termination_flagged BOOLEAN DEFAULT FALSE,
  
  last_computed_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT unique_org_session UNIQUE (org_id, session_id)
);

-- Index for tenancy routing & aggregation
CREATE INDEX IF NOT EXISTS idx_waste_ledger_org_id ON public.waste_ledger(org_id);
