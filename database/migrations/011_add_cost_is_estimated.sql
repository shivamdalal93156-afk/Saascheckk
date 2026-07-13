-- Migration: Add cost_is_estimated flag to prompt_logs and infra_usage tables
-- Added in: Phase 2, migration 011_add_cost_is_estimated.sql

ALTER TABLE prompt_logs ADD COLUMN cost_is_estimated BOOLEAN DEFAULT TRUE NOT NULL;
ALTER TABLE infra_usage ADD COLUMN cost_is_estimated BOOLEAN DEFAULT FALSE NOT NULL;
