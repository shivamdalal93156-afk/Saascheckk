-- Migration 018: Add user_id and team_id columns to manual_spend for assignments support
ALTER TABLE public.manual_spend 
ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES teams(id) ON DELETE SET NULL;
