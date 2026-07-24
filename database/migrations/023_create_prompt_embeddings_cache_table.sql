-- Migration 023: Create prompt_embeddings cache table for zero-cost repeat vector lookups

CREATE TABLE IF NOT EXISTS public.prompt_embeddings (
  prompt_hash TEXT NOT NULL,
  model_version TEXT NOT NULL DEFAULT 'text-embedding-3-small',
  embedding JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (prompt_hash, model_version)
);

CREATE INDEX IF NOT EXISTS idx_prompt_embeddings_lookup 
ON public.prompt_embeddings(prompt_hash, model_version);
