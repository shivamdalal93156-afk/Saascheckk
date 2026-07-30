-- Migration: Recreate bedrock_credentials table to support AWS Bedrock Bearer Token authentication
-- Added in: Phase 2, migration 027_alter_bedrock_credentials.sql

DROP TABLE IF EXISTS bedrock_credentials CASCADE;

CREATE TABLE bedrock_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proxy_route_id UUID UNIQUE NOT NULL REFERENCES proxy_routes(id) ON DELETE CASCADE,
  encrypted_bearer_token TEXT NOT NULL,
  region TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE bedrock_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY bedrock_credentials_policy ON bedrock_credentials
  FOR ALL TO authenticated USING (
    EXISTS (
      SELECT 1 FROM proxy_routes pr 
      WHERE pr.id = bedrock_credentials.proxy_route_id 
      AND check_membership(pr.org_id, auth.uid())
    )
  );
