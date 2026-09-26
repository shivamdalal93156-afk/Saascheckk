/**
 * Prepared Migration Script: Anthropic 11 Claude Models & Batch Pricing Columns
 * 
 * NOTE: As requested by the user, this script is PREPARED ONLY.
 * It will NOT execute writes against the production database without explicit user approval.
 */

import { query, pool } from '../src/config/db.js';

export const ANTHROPIC_MODELS_DATA = [
  {
    model: 'claude-fable-5.1',
    provider: 'anthropic',
    input_rate_per_1m: 10.0,
    output_rate_per_1m: 50.0,
    cache_read_rate_per_1m: 0.25,
    cache_create_rate_per_1m: 12.50,
    cache_create_5m_rate_per_1m: 12.50,
    cache_create_1h_rate_per_1m: 20.0,
    batch_input_rate_per_1m: 5.0,
    batch_output_rate_per_1m: 25.0,
    lifecycle_status: 'live',
    lifecycle_notes: '1M context window; cache read 0.025x ($0.25/1M) per footnote 1; batch 50% discount ($5/$25/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4.8',
    provider: 'anthropic',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 25.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 6.25,
    cache_create_5m_rate_per_1m: 6.25,
    cache_create_1h_rate_per_1m: 10.0,
    batch_input_rate_per_1m: 2.50,
    batch_output_rate_per_1m: 12.50,
    lifecycle_status: 'live',
    lifecycle_notes: '1M context window; fast mode available ($10/$50); batch 50% discount ($2.50/$12.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4.7',
    provider: 'anthropic',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 25.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 6.25,
    cache_create_5m_rate_per_1m: 6.25,
    cache_create_1h_rate_per_1m: 10.0,
    batch_input_rate_per_1m: 2.50,
    batch_output_rate_per_1m: 12.50,
    lifecycle_status: 'live',
    lifecycle_notes: '1M context window; batch 50% discount ($2.50/$12.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4.6',
    provider: 'anthropic',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 25.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 6.25,
    cache_create_5m_rate_per_1m: 6.25,
    cache_create_1h_rate_per_1m: 10.0,
    batch_input_rate_per_1m: 2.50,
    batch_output_rate_per_1m: 12.50,
    lifecycle_status: 'live',
    lifecycle_notes: '1M context window; batch 50% discount ($2.50/$12.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4.5',
    provider: 'anthropic',
    input_rate_per_1m: 5.0,
    output_rate_per_1m: 25.0,
    cache_read_rate_per_1m: 0.50,
    cache_create_rate_per_1m: 6.25,
    cache_create_5m_rate_per_1m: 6.25,
    cache_create_1h_rate_per_1m: 10.0,
    batch_input_rate_per_1m: 2.50,
    batch_output_rate_per_1m: 12.50,
    lifecycle_status: 'live',
    lifecycle_notes: '200K context window; batch 50% discount ($2.50/$12.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4.1',
    provider: 'anthropic',
    input_rate_per_1m: 15.0,
    output_rate_per_1m: 75.0,
    cache_read_rate_per_1m: 1.50,
    cache_create_rate_per_1m: 18.75,
    cache_create_5m_rate_per_1m: 18.75,
    cache_create_1h_rate_per_1m: 30.0,
    batch_input_rate_per_1m: 7.50,
    batch_output_rate_per_1m: 37.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Retired on Claude API; available on Bedrock and Google Cloud; 200K context; batch 50% discount ($7.50/$37.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-opus-4',
    provider: 'anthropic',
    input_rate_per_1m: 15.0,
    output_rate_per_1m: 75.0,
    cache_read_rate_per_1m: 1.50,
    cache_create_rate_per_1m: 18.75,
    cache_create_5m_rate_per_1m: 18.75,
    cache_create_1h_rate_per_1m: 30.0,
    batch_input_rate_per_1m: 7.50,
    batch_output_rate_per_1m: 37.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Retired on Claude API; available on Google Cloud; 200K context; batch 50% discount ($7.50/$37.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-sonnet-4.6',
    provider: 'anthropic',
    input_rate_per_1m: 3.0,
    output_rate_per_1m: 15.0,
    cache_read_rate_per_1m: 0.30,
    cache_create_rate_per_1m: 3.75,
    cache_create_5m_rate_per_1m: 3.75,
    cache_create_1h_rate_per_1m: 6.0,
    batch_input_rate_per_1m: 1.50,
    batch_output_rate_per_1m: 7.50,
    lifecycle_status: 'live',
    lifecycle_notes: '1M context window; batch 50% discount ($1.50/$7.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-sonnet-4.5',
    provider: 'anthropic',
    input_rate_per_1m: 3.0,
    output_rate_per_1m: 15.0,
    cache_read_rate_per_1m: 0.30,
    cache_create_rate_per_1m: 3.75,
    cache_create_5m_rate_per_1m: 3.75,
    cache_create_1h_rate_per_1m: 6.0,
    batch_input_rate_per_1m: 1.50,
    batch_output_rate_per_1m: 7.50,
    lifecycle_status: 'live',
    lifecycle_notes: '200K context window; batch 50% discount ($1.50/$7.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-sonnet-4',
    provider: 'anthropic',
    input_rate_per_1m: 3.0,
    output_rate_per_1m: 15.0,
    cache_read_rate_per_1m: 0.30,
    cache_create_rate_per_1m: 3.75,
    cache_create_5m_rate_per_1m: 3.75,
    cache_create_1h_rate_per_1m: 6.0,
    batch_input_rate_per_1m: 1.50,
    batch_output_rate_per_1m: 7.50,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Retired on Claude API; available on Bedrock and Google Cloud; 200K context; batch 50% discount ($1.50/$7.50/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  },
  {
    model: 'claude-haiku-3.5',
    provider: 'anthropic',
    input_rate_per_1m: 0.80,
    output_rate_per_1m: 4.0,
    cache_read_rate_per_1m: 0.08,
    cache_create_rate_per_1m: 1.0,
    cache_create_5m_rate_per_1m: 1.0,
    cache_create_1h_rate_per_1m: 1.60,
    batch_input_rate_per_1m: 0.40,
    batch_output_rate_per_1m: 2.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Retired on Claude API; available on Bedrock and Google Cloud; 200K context; batch 50% discount ($0.40/$2.00/1M). Cited: platform.claude.com/docs/en/about-claude/pricing'
  }
];

export function generateMigrationSQL() {
  const statements = [];
  statements.push(`-- 1. Apply Schema Changes for Batch Pricing (Migration 068)`);
  statements.push(`ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS batch_input_rate_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS batch_output_rate_per_1m NUMERIC(10, 4) DEFAULT NULL;

COMMENT ON COLUMN public.model_pricing.batch_input_rate_per_1m IS 'Batch processing input token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';
COMMENT ON COLUMN public.model_pricing.batch_output_rate_per_1m IS 'Batch processing output token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';
`);

  statements.push(`-- 2. Upsert All 11 Claude Models with Base, Cache, and Batch Rates`);
  for (const item of ANTHROPIC_MODELS_DATA) {
    const sql = `
INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m,
  cache_read_rate_per_1m, cache_create_rate_per_1m,
  cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
  batch_input_rate_per_1m, batch_output_rate_per_1m,
  lifecycle_status, lifecycle_notes
) VALUES (
  '${item.model}',
  '${item.provider}',
  ${item.input_rate_per_1m},
  ${item.output_rate_per_1m},
  ${item.cache_read_rate_per_1m},
  ${item.cache_create_rate_per_1m},
  ${item.cache_create_5m_rate_per_1m},
  ${item.cache_create_1h_rate_per_1m},
  ${item.batch_input_rate_per_1m},
  ${item.batch_output_rate_per_1m},
  '${item.lifecycle_status}',
  ${item.lifecycle_notes ? `'${item.lifecycle_notes.replace(/'/g, "''")}'` : 'NULL'}
)
ON CONFLICT (model) DO UPDATE SET
  provider = EXCLUDED.provider,
  input_rate_per_1m = EXCLUDED.input_rate_per_1m,
  output_rate_per_1m = EXCLUDED.output_rate_per_1m,
  cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
  cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
  cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
  cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
  batch_input_rate_per_1m = EXCLUDED.batch_input_rate_per_1m,
  batch_output_rate_per_1m = EXCLUDED.batch_output_rate_per_1m,
  lifecycle_status = EXCLUDED.lifecycle_status,
  lifecycle_notes = EXCLUDED.lifecycle_notes;`;
    statements.push(sql);
  }
  return statements.join('\n');
}

/**
 * Execution function - ONLY CALLABLE AFTER EXPLICIT USER APPROVAL.
 */
export async function executeAnthropicMigration() {
  console.log('--- Applying Schema Changes (Migration 068) ---');
  await query(`
    ALTER TABLE public.model_pricing
      ADD COLUMN IF NOT EXISTS batch_input_rate_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS batch_output_rate_per_1m NUMERIC(10, 4) DEFAULT NULL;

    COMMENT ON COLUMN public.model_pricing.batch_input_rate_per_1m IS 'Batch processing input token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';
    COMMENT ON COLUMN public.model_pricing.batch_output_rate_per_1m IS 'Batch processing output token rate per 1M tokens. NOTE: Reference/display only — live batch billing currently applies hardcoded 0.5x in batchApiService.js.';
  `);

  console.log('--- Executing Upserts for 11 Claude Models ---');
  for (const item of ANTHROPIC_MODELS_DATA) {
    const text = `
      INSERT INTO public.model_pricing (
        model, provider, input_rate_per_1m, output_rate_per_1m,
        cache_read_rate_per_1m, cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
        batch_input_rate_per_1m, batch_output_rate_per_1m,
        lifecycle_status, lifecycle_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (model) DO UPDATE SET
        provider = EXCLUDED.provider,
        input_rate_per_1m = EXCLUDED.input_rate_per_1m,
        output_rate_per_1m = EXCLUDED.output_rate_per_1m,
        cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
        cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
        cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
        batch_input_rate_per_1m = EXCLUDED.batch_input_rate_per_1m,
        batch_output_rate_per_1m = EXCLUDED.batch_output_rate_per_1m,
        lifecycle_status = EXCLUDED.lifecycle_status,
        lifecycle_notes = EXCLUDED.lifecycle_notes
      RETURNING model, input_rate_per_1m, output_rate_per_1m, batch_input_rate_per_1m, batch_output_rate_per_1m;
    `;
    const values = [
      item.model,
      item.provider,
      item.input_rate_per_1m,
      item.output_rate_per_1m,
      item.cache_read_rate_per_1m,
      item.cache_create_rate_per_1m,
      item.cache_create_5m_rate_per_1m,
      item.cache_create_1h_rate_per_1m,
      item.batch_input_rate_per_1m,
      item.batch_output_rate_per_1m,
      item.lifecycle_status,
      item.lifecycle_notes ?? null
    ];
    await query(text, values);
  }
  console.log('--- Migration Complete: 11 Claude models updated/inserted with batch pricing ---');
}

// CLI execution entrypoint
if (process.argv[1] && process.argv[1].includes('prepare-anthropic-batch-migration.js')) {
  executeAnthropicMigration()
    .then(() => {
      console.log('Migration finished successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
