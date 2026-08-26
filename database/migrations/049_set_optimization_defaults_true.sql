-- Migration 049: Set default state of all optimization features to TRUE on organizations table
ALTER TABLE public.organizations ALTER COLUMN cache_eligible SET DEFAULT TRUE;
ALTER TABLE public.organizations ALTER COLUMN cache_breakpoint_optimizer SET DEFAULT TRUE;
ALTER TABLE public.organizations ALTER COLUMN diff_context_reconstruction SET DEFAULT TRUE;
ALTER TABLE public.organizations ALTER COLUMN context_compaction SET DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS unique_org_null_key_routing_pref 
ON public.model_routing_preferences (org_id) 
WHERE developer_key_id IS NULL;

