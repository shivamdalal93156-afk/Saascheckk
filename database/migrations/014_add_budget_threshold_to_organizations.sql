-- Add budget_threshold_usd column to organizations table
ALTER TABLE organizations 
ADD COLUMN budget_threshold_usd NUMERIC(10, 2) DEFAULT 0.00;
