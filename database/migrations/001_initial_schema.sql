-- Drop conflicting tables from previous attempt to ensure clean rebuild
DROP TABLE IF EXISTS provider_usage CASCADE;
DROP TABLE IF EXISTS integrations CASCADE;
DROP TABLE IF EXISTS organizations CASCADE;
DROP TYPE IF EXISTS provider_enum CASCADE;

-- Enable pgcrypto for UUID generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Provider Type Enum
CREATE TYPE provider_enum AS ENUM ('openai', 'anthropic');

-- Organizations Table
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Integrations Table
CREATE TABLE IF NOT EXISTS integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider provider_enum NOT NULL,
    encrypted_api_key TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Provider Usage Table
CREATE TABLE IF NOT EXISTS provider_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    team_id UUID NULL, -- Stays NULL in Phase 1
    integration_id UUID NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    provider provider_enum NOT NULL,
    provider_workspace_id TEXT NULL,
    provider_key_id TEXT NULL,
    model TEXT NOT NULL,
    date_bucket DATE NOT NULL,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0.000000,
    raw_response_json JSONB NOT NULL,
    fetched_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT provider_usage_unique_bucket UNIQUE (integration_id, provider_workspace_id, provider_key_id, model, date_bucket)
);

-- Index for analytics aggregation
CREATE INDEX IF NOT EXISTS idx_provider_usage_query ON provider_usage(org_id, date_bucket);
