-- Migration 031: Add gemini-compatible to proxy_routes compatibility_mode CHECK constraint

ALTER TABLE public.proxy_routes DROP CONSTRAINT IF EXISTS proxy_routes_compatibility_mode_check;

ALTER TABLE public.proxy_routes ADD CONSTRAINT proxy_routes_compatibility_mode_check 
  CHECK (compatibility_mode IN ('openai-compatible', 'anthropic-compatible', 'bedrock-compatible', 'gemini-compatible'));
