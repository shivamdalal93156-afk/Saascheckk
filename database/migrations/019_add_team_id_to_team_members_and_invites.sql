-- Migration 019: Add team_id to team_members and invites, add UNIQUE constraint, and backfill existing team_members

-- 1. Remove composite primary key constraint on team_members if exists
ALTER TABLE public.team_members DROP CONSTRAINT IF EXISTS team_members_pkey;

-- 2. Add id primary key column if not exists
ALTER TABLE public.team_members ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE public.team_members ADD CONSTRAINT team_members_pkey PRIMARY KEY (id);

-- 3. Add team_id column to team_members
ALTER TABLE public.team_members ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.teams(id) ON DELETE CASCADE;

-- 4. Add UNIQUE constraint on (team_id, user_id)
ALTER TABLE public.team_members DROP CONSTRAINT IF EXISTS unique_team_user_member;
ALTER TABLE public.team_members ADD CONSTRAINT unique_team_user_member UNIQUE (team_id, user_id);

-- 5. Add team_id to invites table
ALTER TABLE public.invites ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.teams(id) ON DELETE CASCADE;

-- 6. Auto-backfill existing NULL team_members to their organization's primary team if one exists
UPDATE public.team_members tm
SET team_id = (
  SELECT t.id FROM public.teams t WHERE t.org_id = tm.org_id ORDER BY t.created_at ASC LIMIT 1
)
WHERE tm.team_id IS NULL AND EXISTS (SELECT 1 FROM public.teams t WHERE t.org_id = tm.org_id);

-- 7. Update sync_org_owner_to_membership trigger function
CREATE OR REPLACE FUNCTION sync_org_owner_to_membership()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.owner_id IS NOT NULL AND (OLD IS NULL OR OLD.owner_id IS NULL OR NEW.owner_id != OLD.owner_id) THEN
        DELETE FROM team_members WHERE user_id = NEW.owner_id AND team_id IS NULL;
        
        INSERT INTO team_members (org_id, user_id, role, team_id)
        VALUES (NEW.id, NEW.owner_id, 'owner', NULL);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
