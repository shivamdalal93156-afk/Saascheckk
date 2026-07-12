-- Drop stale infra_usage table if it exists from the old database
DROP TABLE IF EXISTS infra_usage CASCADE;

-- Create infra_usage table
CREATE TABLE infra_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    team_id UUID NULL, -- Stays NULL in Phase 1-3
    integration_id UUID NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    provider provider_enum NOT NULL,
    resource_or_sku TEXT NOT NULL,
    date_bucket DATE NOT NULL,
    quantity NUMERIC NOT NULL,
    unit TEXT NOT NULL,
    cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0.000000,
    raw_response_json JSONB NOT NULL,
    fetched_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT infra_usage_unique_bucket UNIQUE (integration_id, resource_or_sku, date_bucket)
);

-- Index for aggregate queries
CREATE INDEX IF NOT EXISTS idx_infra_usage_query ON infra_usage(org_id, date_bucket);
