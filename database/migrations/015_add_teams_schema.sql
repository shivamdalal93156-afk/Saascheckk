-- 1. Create teams table
CREATE TABLE IF NOT EXISTS teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()),
  UNIQUE (org_id, name)
);

-- 2. Create team_routes join table
CREATE TABLE IF NOT EXISTS team_routes (
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  proxy_route_id UUID NOT NULL REFERENCES proxy_routes(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, proxy_route_id)
);

-- 3. Add team_id column to developer_keys if not exists
ALTER TABLE developer_keys
ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES teams(id) ON DELETE SET NULL;

-- 4. Option A Migration: Auto-create 'Unassigned' team for existing orgs, link existing proxy routes, and bulk-assign existing developer_keys
DO $$
DECLARE
  org_rec RECORD;
  default_team_id UUID;
BEGIN
  FOR org_rec IN SELECT id FROM organizations LOOP
    -- Create or fetch default 'Unassigned' team
    INSERT INTO teams (org_id, name)
    VALUES (org_rec.id, 'Unassigned')
    ON CONFLICT (org_id, name) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO default_team_id;

    -- Link existing proxy routes to default team
    INSERT INTO team_routes (team_id, proxy_route_id)
    SELECT default_team_id, id FROM proxy_routes WHERE org_id = org_rec.id
    ON CONFLICT DO NOTHING;

    -- Bulk assign existing developer_keys (WHERE team_id IS NULL) to default team
    UPDATE developer_keys
    SET team_id = default_team_id
    WHERE org_id = org_rec.id AND team_id IS NULL;
  END LOOP;
END $$;
