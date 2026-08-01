-- Migration: 028_add_missing_indexes_for_spend_perf.sql
-- Purpose: Add missing indexes on foreign keys and commonly filtered columns to optimize dashboard query speeds.

-- 1. prompt_logs table
CREATE INDEX IF NOT EXISTS idx_prompt_logs_dev_key ON prompt_logs(developer_key_id);
CREATE INDEX IF NOT EXISTS idx_prompt_logs_org_id ON prompt_logs(org_id);
CREATE INDEX IF NOT EXISTS idx_prompt_logs_created_at ON prompt_logs(created_at);

-- 2. developer_keys table
CREATE INDEX IF NOT EXISTS idx_developer_keys_org_id ON developer_keys(org_id);
CREATE INDEX IF NOT EXISTS idx_developer_keys_user_id ON developer_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_developer_keys_team_id ON developer_keys(team_id);

-- 3. team_members table
CREATE INDEX IF NOT EXISTS idx_team_members_team_id ON team_members(team_id);
