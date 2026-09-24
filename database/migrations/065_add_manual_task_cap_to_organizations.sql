-- Migration 065: Add manual_task_cap_usd to organizations and auditing columns to task_spend_ledger
-- Allows developers to set an optional manual override on task spend caps (USD).
-- When NULL, falls back to system-computed default cap.

-- 1. Add manual_task_cap_usd to organizations
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS manual_task_cap_usd NUMERIC(10, 2) DEFAULT NULL;

COMMENT ON COLUMN public.organizations.manual_task_cap_usd IS 'Optional developer-configured spend cap override per continuous task (USD). When NULL, falls back to system-computed default.';

-- 2. Add applicable_cap_usd and cap_source to task_spend_ledger for complete ledger auditing
ALTER TABLE public.task_spend_ledger
ADD COLUMN IF NOT EXISTS applicable_cap_usd NUMERIC(12, 6) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS cap_source TEXT DEFAULT NULL;

COMMENT ON COLUMN public.task_spend_ledger.applicable_cap_usd IS 'The effective task cap applied at reservation/settlement time';
COMMENT ON COLUMN public.task_spend_ledger.cap_source IS 'Source of the cap: manual_override, percentile_derived, or flat_default';
