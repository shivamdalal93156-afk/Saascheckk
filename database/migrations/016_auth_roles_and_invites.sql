-- 1. Create public.user_roles table without default role (strict NOT NULL constraint)
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  app_role VARCHAR(20) NOT NULL CHECK (app_role IN ('admin', 'developer'))
);

-- Ensure DEFAULT is dropped if table existed
ALTER TABLE public.user_roles ALTER COLUMN app_role DROP DEFAULT;

-- 2. Backfill existing accounts into public.user_roles as app_role = 'admin'
INSERT INTO public.user_roles (user_id, workspace_id, app_role)
SELECT 
  u.id as user_id,
  COALESCE(
    (SELECT org_id FROM team_members WHERE team_members.user_id = u.id LIMIT 1),
    (SELECT id FROM organizations WHERE organizations.owner_id = u.id LIMIT 1)
  ) as workspace_id,
  'admin' as app_role
FROM auth.users u
ON CONFLICT (user_id) DO UPDATE 
SET workspace_id = EXCLUDED.workspace_id,
    app_role = EXCLUDED.app_role;

-- 3. Create invites table
CREATE TABLE IF NOT EXISTS invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  workspace_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'developer')),
  invite_token TEXT NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Truncate developer_keys test data (cascades to prompt_logs and loop_resolutions) and replace developer_name with user_id foreign key
TRUNCATE TABLE developer_keys CASCADE;

ALTER TABLE developer_keys DROP COLUMN IF EXISTS developer_name;
ALTER TABLE developer_keys ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
