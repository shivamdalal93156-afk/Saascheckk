-- Migration 037: Add session_created_at to waste_ledger for event-time parity with prompt_logs

-- 1. Add column
ALTER TABLE public.waste_ledger
  ADD COLUMN IF NOT EXISTS session_created_at TIMESTAMP WITH TIME ZONE;

-- 2. Backfill from prompt_logs
UPDATE public.waste_ledger wl
SET session_created_at = sub.min_created
FROM (
  SELECT org_id, session_id, MIN(created_at) as min_created
  FROM public.prompt_logs
  GROUP BY org_id, session_id
) sub
WHERE wl.org_id = sub.org_id AND wl.session_id = sub.session_id;

-- Fallback for any orphan rows with no matching prompt_logs
UPDATE public.waste_ledger
SET session_created_at = last_computed_at
WHERE session_created_at IS NULL;

-- 3. Create index for fast timeframe lookups
CREATE INDEX IF NOT EXISTS idx_waste_ledger_session_created
  ON public.waste_ledger (org_id, session_created_at DESC);
