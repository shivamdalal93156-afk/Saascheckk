-- Migration 024: Create weekly_digests table for schema-grounded AI narrative insights
CREATE TABLE IF NOT EXISTS public.weekly_digests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  week_start_date DATE NOT NULL,
  grounded_claims_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_waste_analyzed_usd NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  email_sent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_org_week UNIQUE (org_id, week_start_date)
);

CREATE INDEX IF NOT EXISTS idx_weekly_digests_org_date ON public.weekly_digests(org_id, week_start_date DESC);
