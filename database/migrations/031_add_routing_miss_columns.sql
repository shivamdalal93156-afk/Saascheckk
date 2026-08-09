-- Migration 031: Add routing miss, escalation, and wasted token cost columns to routing_suggestions_log
-- Purpose: Support Model Routing Cascade-Escalation Safety Layer and accurate cost accounting

ALTER TABLE public.routing_suggestions_log
  ADD COLUMN IF NOT EXISTS routing_miss BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS escalated_to_original BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS miss_reason TEXT,
  ADD COLUMN IF NOT EXISTS wasted_cheap_cost_usd NUMERIC(10,6) DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS wasted_cheap_tokens INTEGER DEFAULT 0;

-- Index for routing miss and dataset collection analytics
CREATE INDEX IF NOT EXISTS idx_routing_sug_miss ON public.routing_suggestions_log(routing_miss, escalated_to_original);
