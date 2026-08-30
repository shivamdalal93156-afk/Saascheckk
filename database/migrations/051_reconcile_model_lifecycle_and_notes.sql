-- Migration 051: Reconcile model lifecycle status and add explicit caveat notes
-- Based on live API testing and official provider documentation verification (August 31, 2026)

ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS lifecycle_notes TEXT NULL;

-- 1. Mark confirmed dead/retired Gemini models
UPDATE public.model_pricing
SET 
  lifecycle_status = 'retired',
  lifecycle_notes = 'Permanently retired by Google (API returns HTTP 404)'
WHERE model IN ('gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro');

-- 2. Mark restricted Gemini 2.5 models with explicit caveat notes
UPDATE public.model_pricing
SET 
  lifecycle_status = 'deprecated',
  lifecycle_notes = 'Restricted to existing customer keys; unavailable to new keys'
WHERE model IN ('gemini-2.5-flash', 'gemini-2.5-pro');

-- 3. Mark live verified Gemini models
UPDATE public.model_pricing
SET 
  lifecycle_status = 'live',
  lifecycle_notes = 'Active flagship multimodal model (HTTP 200 confirmed)'
WHERE model = 'gemini-3.6-flash';

UPDATE public.model_pricing
SET 
  lifecycle_status = 'live',
  lifecycle_notes = 'Active frontier reasoning model (Paid billing tier required)'
WHERE model = 'gemini-3.1-pro-preview';

-- 4. Mark legacy Anthropic models
UPDATE public.model_pricing
SET 
  lifecycle_status = 'deprecated',
  lifecycle_notes = 'Legacy 3.0/3.5 generation (superseded by Claude 5 lineup)'
WHERE model IN ('claude-3-5-sonnet', 'claude-3-5-haiku', 'claude-3-opus', 'claude-3-haiku');

-- 5. Mark live Anthropic models
UPDATE public.model_pricing
SET 
  lifecycle_status = 'live',
  lifecycle_notes = 'Current generation Anthropic endpoint'
WHERE model IN ('claude-fable-5', 'claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4.5');

-- 6. Mark live DeepSeek models
UPDATE public.model_pricing
SET 
  lifecycle_status = 'live',
  lifecycle_notes = 'Active DeepSeek V4 endpoint with dynamic time-of-day off-peak billing'
WHERE model IN ('deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-v4-flash-vision-exp');

-- 7. Document unverified models
UPDATE public.model_pricing
SET 
  lifecycle_notes = 'Unverified via live automated probe; rate carried forward from catalog'
WHERE model IN ('glm-5.2', 'moonshotai/kimi-k3');
