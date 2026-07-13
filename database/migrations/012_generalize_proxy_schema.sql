-- Migration: Create proxy_routes table and link to developer_keys
-- Added in: Phase 2, migration 012_generalize_proxy_schema.sql

CREATE TABLE IF NOT EXISTS proxy_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  upstream_base_url TEXT NOT NULL,
  encrypted_upstream_api_key TEXT NOT NULL,
  compatibility_mode TEXT NOT NULL CHECK (compatibility_mode IN ('openai-compatible', 'anthropic-compatible')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS (cosmetic/inert under current superuser backend connection.
-- Real tenant isolation is enforced at the application layer).
ALTER TABLE proxy_routes ENABLE ROW LEVEL SECURITY;
CREATE POLICY proxy_routes_policy ON proxy_routes
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));

-- Link developer_keys to proxy_routes instead of integrations
ALTER TABLE developer_keys ADD COLUMN proxy_route_id UUID REFERENCES proxy_routes(id) ON DELETE CASCADE;
