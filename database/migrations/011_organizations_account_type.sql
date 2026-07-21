-- Migration 011: Add account_type to organizations table
ALTER TABLE public.organizations 
ADD COLUMN IF NOT EXISTS account_type VARCHAR DEFAULT 'organisation';
