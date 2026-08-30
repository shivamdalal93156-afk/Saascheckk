-- Migration 052: Set unverified lifecycle status for glm-5.2 and moonshotai/kimi-k3
-- Reconciles lifecycle_status field with lifecycle_notes to eliminate contradictions

UPDATE public.model_pricing
SET 
  lifecycle_status = 'unverified',
  lifecycle_notes = 'Unverified: Live endpoint returned 401 (Modal webhook token expired / rotated)'
WHERE model = 'moonshotai/kimi-k3';

UPDATE public.model_pricing
SET 
  lifecycle_status = 'unverified',
  lifecycle_notes = 'Unverified: Model ID not recognized on public gateway; direct VIP API access required'
WHERE model = 'glm-5.2';
