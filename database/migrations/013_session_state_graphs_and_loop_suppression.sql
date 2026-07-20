-- Migration: 013_session_state_graphs_and_loop_suppression.sql
-- Description: Alters loop_resolutions to support loop sequence tracking and creates session_state_graphs table.

-- 1. Drop existing unique constraint
ALTER TABLE loop_resolutions DROP CONSTRAINT IF EXISTS unique_org_session_loop;

-- 2. Add new loop tracking columns
ALTER TABLE loop_resolutions ADD COLUMN IF NOT EXISTS loop_sequence_number INT NOT NULL DEFAULT 1;
ALTER TABLE loop_resolutions ADD COLUMN IF NOT EXISTS last_evaluated_prompt_index INT NOT NULL DEFAULT 0;

-- 3. Add composite unique constraint supporting sequential loops per session
ALTER TABLE loop_resolutions ADD CONSTRAINT unique_org_session_loop_seq UNIQUE (org_id, session_id, loop_sequence_number);

-- 4. Create session_state_graphs table
CREATE TABLE IF NOT EXISTS session_state_graphs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  graph_data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT unique_session_graph UNIQUE (org_id, session_id)
);

-- 5. Enable Row Level Security (RLS)
ALTER TABLE session_state_graphs ENABLE ROW LEVEL SECURITY;

-- 6. Create RLS Policies (reusing the existing check_membership database helper function)
CREATE POLICY session_state_graphs_policy ON session_state_graphs
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
