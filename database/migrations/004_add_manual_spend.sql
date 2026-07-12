-- Create manual_spend table for Tier 3 manual-entry-only connectors (GLM/Z.ai, DeepSeek, Kimi)
CREATE TABLE IF NOT EXISTS manual_spend (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    date_bucket DATE NOT NULL,
    cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0.000000,
    quantity NUMERIC DEFAULT 0,
    unit TEXT DEFAULT 'units',
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT unique_org_provider_date UNIQUE (org_id, provider, date_bucket)
);

-- Index for organization lookups
CREATE INDEX IF NOT EXISTS idx_manual_spend_org ON manual_spend(org_id);

-- Enable Row Level Security (RLS)
ALTER TABLE manual_spend ENABLE ROW LEVEL SECURITY;

-- Clean up any legacy policy
DROP POLICY IF EXISTS manual_spend_rls_policy ON manual_spend;

-- Create policy for multi-tenant isolation
CREATE POLICY manual_spend_rls_policy ON manual_spend
    FOR ALL TO authenticated
    USING (check_membership(org_id, auth.uid()));
