-- Migration 066: Add manual_task_cap_usd to developer_keys for per-key spend guard override
-- Allows individual developer keys to have their own task spend alert ceiling.

ALTER TABLE public.developer_keys 
ADD COLUMN IF NOT EXISTS manual_task_cap_usd NUMERIC(10,2) DEFAULT NULL;
