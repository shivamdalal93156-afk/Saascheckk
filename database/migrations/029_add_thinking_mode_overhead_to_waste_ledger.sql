-- Migration 029: Add thinking_mode_overhead columns to waste_ledger
ALTER TABLE public.waste_ledger
  ADD COLUMN IF NOT EXISTS thinking_mode_overhead_usd NUMERIC(12, 6) DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS thinking_mode_overhead_tokens INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS has_thinking_mode_warning BOOLEAN DEFAULT false;
