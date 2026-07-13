-- Migration: Add 'deepseek' to provider_enum
-- Added in: Phase 2, migration 010_add_deepseek_to_provider_enum.sql

ALTER TYPE provider_enum ADD VALUE IF NOT EXISTS 'deepseek';
