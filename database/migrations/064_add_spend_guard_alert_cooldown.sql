-- Migration 064: Add spend guard alert cooldown tracking to task_spend_ledger
-- Enables atomic claim-locking to ensure exactly one alert is dispatched when a task crosses its spend cap

ALTER TABLE public.task_spend_ledger
ADD COLUMN IF NOT EXISTS alert_sent_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_task_spend_ledger_alert 
ON public.task_spend_ledger(org_id, alert_sent_at);

COMMENT ON COLUMN public.task_spend_ledger.alert_sent_at IS 'Timestamp of the spend cap exceeded alert dispatched for this task';
