-- Add unique constraint to integrations to prevent duplicate providers per organization
ALTER TABLE integrations 
ADD CONSTRAINT integrations_org_id_provider_unique UNIQUE (org_id, provider);

-- Add inference API key storage to integrations table
ALTER TABLE integrations 
ADD COLUMN encrypted_inference_api_key TEXT;

-- Comment for clarity
COMMENT ON COLUMN integrations.encrypted_inference_api_key IS 'Encrypted standard API key used for inference tasks (like Loop Resolution suggestion generation)';
