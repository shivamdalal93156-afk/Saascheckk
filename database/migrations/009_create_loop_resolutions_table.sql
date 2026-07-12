-- Create Loop Resolutions Table
CREATE TABLE IF NOT EXISTS loop_resolutions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    developer_key_id UUID NOT NULL REFERENCES developer_keys(id) ON DELETE CASCADE,
    project_name TEXT NOT NULL,
    flagged_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    
    -- Details of the loop sequence (Jaccard scores, prompt counts, timestamps)
    loop_details JSONB NOT NULL,
    
    -- Suggestion card output (Nullable to support missing key or parsing failures)
    resolved_prompt TEXT,
    failed_reason TEXT,
    estimated_tokens_saved BIGINT DEFAULT 0,
    estimated_cost_saved NUMERIC(10,6) DEFAULT 0.000000,
    
    -- Resolution workflow state
    status VARCHAR(25) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed', 'failed_to_resolve')),
    resolved_at TIMESTAMP WITH TIME ZONE,
    
    CONSTRAINT unique_org_session_loop UNIQUE (org_id, session_id)
);

-- Index for tenancy lookups
CREATE INDEX IF NOT EXISTS idx_loop_resolutions_query ON loop_resolutions(org_id, flagged_at DESC);

-- Enable RLS
ALTER TABLE loop_resolutions ENABLE ROW LEVEL SECURITY;

-- Policy using the security definer membership helper
DROP POLICY IF EXISTS loop_resolutions_policy ON loop_resolutions;
CREATE POLICY loop_resolutions_policy ON loop_resolutions
    FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
