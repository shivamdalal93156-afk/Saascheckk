-- Migration: Create bedrock_credentials table for isolated Amazon Bedrock provider configurations
-- Added in: Phase 2, migration 026_create_bedrock_credentials.sql

CREATE TABLE IF NOT EXISTS bedrock_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proxy_route_id UUID UNIQUE NOT NULL REFERENCES proxy_routes(id) ON DELETE CASCADE,
  access_key_id TEXT NOT NULL,
  encrypted_secret_access_key TEXT NOT NULL,
  region TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS (cosmetic/inert under current superuser backend connection)
ALTER TABLE bedrock_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY bedrock_credentials_policy ON bedrock_credentials
  FOR ALL TO authenticated USING (
    EXISTS (
      SELECT 1 FROM proxy_routes pr 
      WHERE pr.id = bedrock_credentials.proxy_route_id 
      AND check_membership(pr.org_id, auth.uid())
    )
  );

-- Alter proxy_routes CHECK constraint to allow bedrock-compatible compatibility_mode
ALTER TABLE proxy_routes DROP CONSTRAINT IF EXISTS proxy_routes_compatibility_mode_check;
ALTER TABLE proxy_routes ADD CONSTRAINT proxy_routes_compatibility_mode_check 
  CHECK (compatibility_mode IN ('openai-compatible', 'anthropic-compatible', 'bedrock-compatible'));

