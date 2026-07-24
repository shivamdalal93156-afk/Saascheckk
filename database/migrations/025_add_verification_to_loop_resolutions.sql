-- Migration 025: Add Verification Loop columns to loop_resolutions table

ALTER TABLE public.loop_resolutions
ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified',
ADD COLUMN IF NOT EXISTS equivalence_score NUMERIC NULL,
ADD COLUMN IF NOT EXISTS candidate_prompt_text TEXT NULL,
ADD COLUMN IF NOT EXISTS test_completion_text TEXT NULL,
ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE NULL;

-- Index for quick lookup of unverified loop resolutions in batch cron passes
CREATE INDEX IF NOT EXISTS idx_loop_resolutions_verification_status 
ON public.loop_resolutions (verification_status) 
WHERE verification_status = 'unverified';
