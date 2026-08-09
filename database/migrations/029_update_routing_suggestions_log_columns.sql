-- Migration 029: Add complexity and auto-routing tracking columns to routing_suggestions_log
-- Purpose: Support Phase 1 Model Auto-Routing with LLM Complexity Judge and training dataset collection

ALTER TABLE public.routing_suggestions_log
  ADD COLUMN IF NOT EXISTS complexity_score INTEGER DEFAULT 1,
  ADD COLUMN IF NOT EXISTS original_model TEXT,
  ADD COLUMN IF NOT EXISTS final_model TEXT,
  ADD COLUMN IF NOT EXISTS was_auto_routed BOOLEAN DEFAULT FALSE;

-- Index for complexity analysis and model comparison analytics
CREATE INDEX IF NOT EXISTS idx_routing_log_complexity ON public.routing_suggestions_log(complexity_score, was_auto_routed);
