-- Migration 056: Add budget alert cooldown tracking to user_roles and organizations

-- 1. Add last_budget_alert_sent_at to user_roles (for individual employee budget alerts)
ALTER TABLE public.user_roles
ADD COLUMN IF NOT EXISTS last_budget_alert_sent_at TIMESTAMPTZ DEFAULT NULL;

-- 2. Add last_budget_alert_sent_at to organizations (for workspace-wide budget alerts)
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS last_budget_alert_sent_at TIMESTAMPTZ DEFAULT NULL;

COMMENT ON COLUMN public.user_roles.last_budget_alert_sent_at IS 'Timestamp of the last budget exceeded notification email dispatched to the user';
COMMENT ON COLUMN public.organizations.last_budget_alert_sent_at IS 'Timestamp of the last workspace-wide budget exceeded notification email dispatched to admin';
