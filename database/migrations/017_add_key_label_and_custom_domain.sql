-- Migration 017: Add key_label and custom_domain columns to developer_keys table
ALTER TABLE developer_keys
ADD COLUMN IF NOT EXISTS key_label TEXT DEFAULT 'Developer Key';

ALTER TABLE developer_keys
ADD COLUMN IF NOT EXISTS custom_domain TEXT;
