-- 063_create_spend_guard_ledger.sql
-- Runaway Spend Guard (Phase 2): Atomic Task Ledger & Shadow Observability Log

-- 1. Task Spend Ledger (Server-side atomic check-and-increment ledger)
CREATE TABLE IF NOT EXISTS public.task_spend_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  developer_key_id UUID REFERENCES public.developer_keys(id),
  session_ids TEXT[] DEFAULT '{}',
  last_session_id TEXT,
  root_user_signature TEXT,
  last_messages_hash TEXT,
  last_msg_count INTEGER DEFAULT 0,
  reserved_cost_usd NUMERIC(12, 6) DEFAULT 0.000000,
  settled_cost_usd NUMERIC(12, 6) DEFAULT 0.000000,
  request_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_task_spend_ledger_org_task UNIQUE (org_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_task_spend_ledger_active 
  ON public.task_spend_ledger(org_id, developer_key_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_spend_ledger_sessions 
  ON public.task_spend_ledger USING GIN (session_ids);

ALTER TABLE public.task_spend_ledger ENABLE ROW LEVEL SECURITY;

-- 2. Shadow Spend Guard Log (Auditable out-of-band evaluation history)
CREATE TABLE IF NOT EXISTS public.shadow_spend_guard_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID REFERENCES public.developer_keys(id),
  session_id TEXT,
  prompt_log_id UUID REFERENCES public.prompt_logs(id),
  task_id TEXT NOT NULL,
  resolution_method TEXT NOT NULL,
  reserved_cost_usd NUMERIC(12, 6) NOT NULL,
  settled_cost_usd NUMERIC(12, 6),
  running_task_spend_usd NUMERIC(12, 6) NOT NULL,
  applicable_cap_usd NUMERIC(12, 6) NOT NULL,
  cap_source TEXT NOT NULL,
  would_block BOOLEAN DEFAULT FALSE,
  block_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shadow_spend_guard_log_org_created 
  ON public.shadow_spend_guard_log(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shadow_spend_guard_log_task 
  ON public.shadow_spend_guard_log(org_id, task_id);

ALTER TABLE public.shadow_spend_guard_log ENABLE ROW LEVEL SECURITY;
