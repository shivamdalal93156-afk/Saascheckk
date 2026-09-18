-- Migration 062: Add hidden_at column to developer_keys for soft deletion / UI hiding
-- Allows developer keys to be hidden from active lists without hard deletion,
-- preserving all historical references in prompt_logs, waste_ledger, etc.

ALTER TABLE public.developer_keys
ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_developer_keys_hidden_at
ON public.developer_keys(org_id, hidden_at)
WHERE hidden_at IS NULL;
