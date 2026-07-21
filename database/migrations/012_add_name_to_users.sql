-- Migration 012: Add name column to auth.users table
ALTER TABLE auth.users 
ADD COLUMN IF NOT EXISTS name VARCHAR(255);
