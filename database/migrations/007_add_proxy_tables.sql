-- Migration: 007_add_proxy_tables.sql
-- Purpose: Add tables for Phase 2 Proxy (developer keys and prompt logs)

CREATE TABLE IF NOT EXISTS developer_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  developer_name TEXT NOT NULL,
  api_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prompt_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  developer_key_id UUID NOT NULL REFERENCES developer_keys(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_text TEXT NOT NULL,
  completion_text TEXT NOT NULL,
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  project_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE developer_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_logs ENABLE ROW LEVEL SECURITY;

-- Select policies
DROP POLICY IF EXISTS developer_keys_policy ON developer_keys;
CREATE POLICY developer_keys_policy ON developer_keys
  FOR ALL
  TO authenticated
  USING (check_membership(org_id, auth.uid()));

DROP POLICY IF EXISTS prompt_logs_policy ON prompt_logs;
CREATE POLICY prompt_logs_policy ON prompt_logs
  FOR ALL
  TO authenticated
  USING (check_membership(org_id, auth.uid()));
