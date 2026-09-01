-- Migration 053: Add billing_review_required flag and partial index to organizations
ALTER TABLE public.organizations 
ADD COLUMN IF NOT EXISTS billing_review_required BOOLEAN DEFAULT FALSE NOT NULL;

CREATE INDEX IF NOT EXISTS idx_organizations_billing_review 
  ON public.organizations(billing_review_required) 
  WHERE billing_review_required = TRUE;
