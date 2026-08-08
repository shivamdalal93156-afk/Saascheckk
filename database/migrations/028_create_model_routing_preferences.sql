-- Migration 028: Create model_routing_preferences and routing_suggestions_log tables
-- Purpose: Support Phase 1 Model Routing Suggestion feature with provider-availability filtering

CREATE TABLE IF NOT EXISTS public.model_routing_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID NOT NULL REFERENCES public.developer_keys(id) ON DELETE CASCADE,
  enabled BOOLEAN DEFAULT FALSE,
  accepted_categories JSONB DEFAULT '{}',
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT unique_dev_key_routing_pref UNIQUE (developer_key_id)
);

CREATE TABLE IF NOT EXISTS public.routing_suggestions_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  developer_key_id UUID NOT NULL REFERENCES public.developer_keys(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  category TEXT NOT NULL,
  actual_model TEXT NOT NULL,
  suggested_model TEXT NOT NULL,
  estimated_savings_pct NUMERIC(5,2) NOT NULL,
  estimated_savings_usd NUMERIC(10,6) NOT NULL,
  user_accepted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_routing_pref_dev_key ON public.model_routing_preferences(developer_key_id);
CREATE INDEX IF NOT EXISTS idx_routing_sug_org_dev ON public.routing_suggestions_log(org_id, developer_key_id, created_at DESC);

-- Enable RLS
ALTER TABLE public.model_routing_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_suggestions_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS model_routing_preferences_policy ON public.model_routing_preferences;
CREATE POLICY model_routing_preferences_policy ON public.model_routing_preferences
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));

DROP POLICY IF EXISTS routing_suggestions_log_policy ON public.routing_suggestions_log;
CREATE POLICY routing_suggestions_log_policy ON public.routing_suggestions_log
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
