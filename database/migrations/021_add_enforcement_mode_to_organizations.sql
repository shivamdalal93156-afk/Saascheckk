-- Migration 021: Add enforcement_mode column to organizations table
ALTER TABLE public.organizations
ADD COLUMN IF NOT EXISTS enforcement_mode VARCHAR(20) DEFAULT 'alert_only' CHECK (enforcement_mode IN ('alert_only', 'block'));
