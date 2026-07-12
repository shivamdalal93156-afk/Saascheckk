-- 1. Add owner_id to organizations referencing auth.users (nullable initially)
ALTER TABLE organizations 
ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- 2. Create team_members table
CREATE TABLE IF NOT EXISTS team_members (
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    PRIMARY KEY (org_id, user_id)
);

-- Index for membership lookups
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id);

-- 3. Create RLS Helper Functions (SECURITY DEFINER to prevent policy recursion)
CREATE OR REPLACE FUNCTION check_membership(org_uuid UUID, user_uuid UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.team_members 
        WHERE team_members.org_id = org_uuid AND team_members.user_id = user_uuid
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION check_membership_role(org_uuid UUID, user_uuid UUID, allowed_roles VARCHAR[])
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.team_members 
        WHERE team_members.org_id = org_uuid 
          AND team_members.user_id = user_uuid 
          AND team_members.role = ANY(allowed_roles)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4. Create Trigger to automatically write/sync team_members on owner_id update
CREATE OR REPLACE FUNCTION sync_org_owner_to_membership()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.owner_id IS NOT NULL AND (OLD IS NULL OR OLD.owner_id IS NULL OR NEW.owner_id != OLD.owner_id) THEN
        INSERT INTO team_members (org_id, user_id, role)
        VALUES (NEW.id, NEW.owner_id, 'owner')
        ON CONFLICT (org_id, user_id) 
        DO UPDATE SET role = 'owner';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if exists to prevent duplicate error
DROP TRIGGER IF EXISTS trg_sync_org_owner_to_membership ON organizations;

CREATE TRIGGER trg_sync_org_owner_to_membership
AFTER INSERT OR UPDATE OF owner_id ON organizations
FOR EACH ROW
EXECUTE FUNCTION sync_org_owner_to_membership();

-- 5. Enable Row Level Security on all org-scoped tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE infra_usage ENABLE ROW LEVEL SECURITY;

-- Clean up any legacy policies to prevent parse overlap conflicts
DROP POLICY IF EXISTS org_select_policy ON organizations;
DROP POLICY IF EXISTS org_insert_policy ON organizations;
DROP POLICY IF EXISTS org_update_policy ON organizations;
DROP POLICY IF EXISTS org_delete_policy ON organizations;
DROP POLICY IF EXISTS members_select_policy ON team_members;
DROP POLICY IF EXISTS members_write_policy ON team_members;
DROP POLICY IF EXISTS integrations_rls_policy ON integrations;
DROP POLICY IF EXISTS provider_usage_rls_policy ON provider_usage;
DROP POLICY IF EXISTS infra_usage_rls_policy ON infra_usage;

-- =====================================================================
-- organizations Policies
-- =====================================================================
CREATE POLICY org_select_policy ON organizations
    FOR SELECT TO authenticated
    USING (check_membership(id, auth.uid()));

CREATE POLICY org_insert_policy ON organizations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = auth.uid());

CREATE POLICY org_update_policy ON organizations
    FOR UPDATE TO authenticated
    USING (check_membership_role(id, auth.uid(), ARRAY['owner', 'admin']));

CREATE POLICY org_delete_policy ON organizations
    FOR DELETE TO authenticated
    USING (check_membership_role(id, auth.uid(), ARRAY['owner']));

-- =====================================================================
-- team_members Policies
-- =====================================================================
CREATE POLICY members_select_policy ON team_members
    FOR SELECT TO authenticated
    USING (check_membership(org_id, auth.uid()));

CREATE POLICY members_write_policy ON team_members
    FOR ALL TO authenticated
    USING (check_membership_role(org_id, auth.uid(), ARRAY['owner', 'admin']))
    WITH CHECK (check_membership_role(org_id, auth.uid(), ARRAY['owner', 'admin']));

-- =====================================================================
-- integrations Policies
-- =====================================================================
CREATE POLICY integrations_rls_policy ON integrations
    FOR ALL TO authenticated
    USING (check_membership(org_id, auth.uid()))
    WITH CHECK (check_membership(org_id, auth.uid()));

-- =====================================================================
-- provider_usage Policies
-- =====================================================================
CREATE POLICY provider_usage_rls_policy ON provider_usage
    FOR ALL TO authenticated
    USING (check_membership(org_id, auth.uid()))
    WITH CHECK (check_membership(org_id, auth.uid()));

-- =====================================================================
-- infra_usage Policies
-- =====================================================================
CREATE POLICY infra_usage_rls_policy ON infra_usage
    FOR ALL TO authenticated
    USING (check_membership(org_id, auth.uid()))
    WITH CHECK (check_membership(org_id, auth.uid()));
