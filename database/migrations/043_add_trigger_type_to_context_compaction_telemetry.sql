-- Migration 043: Add trigger_type to context_compaction_telemetry
-- Purpose: Distinguish between token_threshold, routing_transition, conversational_supersession, and file_supersession

ALTER TABLE public.context_compaction_telemetry
ADD COLUMN IF NOT EXISTS trigger_type TEXT DEFAULT 'token_threshold';

CREATE INDEX IF NOT EXISTS idx_compaction_telemetry_trigger_type
  ON public.context_compaction_telemetry(org_id, trigger_type);
