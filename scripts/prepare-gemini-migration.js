/**
 * Prepared Migration Script: Google Gemini 10 Models (2 Corrections + 8 New Models)
 * 
 * NOTE: As requested by the user, this script is PREPARED ONLY.
 * It will NOT execute writes against the production database without explicit user approval.
 */

import { query, pool } from '../src/config/db.js';

export const GEMINI_MODELS_DATA = [
  // =========================================================================
  // 1. CORRECTIONS TO EXISTING WRONG ROWS
  // =========================================================================
  {
    model: 'gemini-3.1-pro-preview',
    provider: 'google',
    input_rate_per_1m: 2.0,
    output_rate_per_1m: 12.0,
    cache_read_rate_per_1m: 0.20,
    cache_create_rate_per_1m: 2.0,
    cache_create_5m_rate_per_1m: 2.0,
    cache_create_1h_rate_per_1m: 2.0,
    input_rate_long_per_1m: 4.0,
    output_rate_long_per_1m: 18.0,
    cache_read_rate_long_per_1m: 0.40,
    cache_create_rate_long_per_1m: 4.0,
    cache_create_5m_rate_long_per_1m: 4.0,
    cache_create_1h_rate_long_per_1m: 4.0,
    long_context_threshold_tokens: 200000,
    batch_input_rate_per_1m: 1.0,
    batch_output_rate_per_1m: 6.0,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active frontier reasoning model (Verified live from ai.google.dev/gemini-api/docs/pricing). Rate <=200k: $2.00/$12.00 (cache read $0.20); >200k: $4.00/$18.00 (cache read $0.40). Storage: $4.50/1M tokens/hour. Batch 50% discount ($1.00/$6.00 <=200k, $2.00/$9.00 >200k). No scheduled 2027 change.'
  },
  {
    model: 'gemini-2.5-pro',
    provider: 'google',
    input_rate_per_1m: 1.25,
    output_rate_per_1m: 10.0,
    cache_read_rate_per_1m: 0.125,
    cache_create_rate_per_1m: 1.25,
    cache_create_5m_rate_per_1m: 1.25,
    cache_create_1h_rate_per_1m: 1.25,
    input_rate_long_per_1m: 2.50,
    output_rate_long_per_1m: 15.0,
    cache_read_rate_long_per_1m: 0.25,
    cache_create_rate_long_per_1m: 2.50,
    cache_create_5m_rate_long_per_1m: 2.50,
    cache_create_1h_rate_long_per_1m: 2.50,
    long_context_threshold_tokens: 200000,
    batch_input_rate_per_1m: 0.625,
    batch_output_rate_per_1m: 5.0,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Restricted to existing customer keys (Verified live from ai.google.dev/gemini-api/docs/pricing). Rate <=200k: $1.25/$10.00 (cache read $0.125); >200k: $2.50/$15.00 (cache read $0.25). Storage: $4.50/1M tokens/hour. Batch 50% discount ($0.625/$5.00 <=200k, $1.25/$7.50 >200k). No scheduled 2027 change.'
  },

  // =========================================================================
  // 2. NEW FLASH-TIER CHAT MODELS
  // =========================================================================
  {
    model: 'gemini-3.8-flash',
    provider: 'google',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 3.75,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.375,
    batch_output_rate_per_1m: 1.875,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active flagship Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Base: $0.75/$3.75, cache read $0.075, storage $0.50/1M tokens/hr. Batch 50% ($0.375/$1.875). [SCHEDULED PRICE STEP: Jan 1, 2027 -> Input: $1.50, Output: $7.50, Cache Read: $0.15, Storage: $1.00/1M tokens/hr, Batch: $0.75/$3.75]'
  },
  {
    model: 'gemini-3.7-flash',
    provider: 'google',
    input_rate_per_1m: 0.75,
    output_rate_per_1m: 3.75,
    cache_read_rate_per_1m: 0.075,
    cache_create_rate_per_1m: 0.75,
    cache_create_5m_rate_per_1m: 0.75,
    cache_create_1h_rate_per_1m: 0.75,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.375,
    batch_output_rate_per_1m: 1.875,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active high-speed Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Base: $0.75/$3.75, cache read $0.075, storage $0.50/1M tokens/hr. Batch 50% ($0.375/$1.875). [SCHEDULED PRICE STEP: Jan 1, 2027 -> Input: $1.50, Output: $7.50, Cache Read: $0.15, Storage: $1.00/1M tokens/hr, Batch: $0.75/$3.75]'
  },
  {
    model: 'gemini-3.5-flash',
    provider: 'google',
    input_rate_per_1m: 1.50,
    output_rate_per_1m: 9.00,
    cache_read_rate_per_1m: 0.15,
    cache_create_rate_per_1m: 1.50,
    cache_create_5m_rate_per_1m: 1.50,
    cache_create_1h_rate_per_1m: 1.50,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.75,
    batch_output_rate_per_1m: 4.50,
    lifecycle_status: 'live',
    lifecycle_notes: 'Active Flash model (Verified live from ai.google.dev/gemini-api/docs/pricing). Base: $1.50/$9.00, cache read $0.15, storage $1.00/1M tokens/hr. Batch 50% ($0.75/$4.50). Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-3.5-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.30,
    output_rate_per_1m: 2.50,
    cache_read_rate_per_1m: 0.03,
    cache_create_rate_per_1m: 0.30,
    cache_create_5m_rate_per_1m: 0.30,
    cache_create_1h_rate_per_1m: 0.30,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.15,
    batch_output_rate_per_1m: 1.25,
    lifecycle_status: 'live',
    lifecycle_notes: 'Cost-efficient Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Base: $0.30/$2.50, cache read $0.03, storage $1.00/1M tokens/hr. Batch 50% ($0.15/$1.25). Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-3.1-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.25,
    output_rate_per_1m: 1.50,
    cache_read_rate_per_1m: 0.025,
    cache_create_rate_per_1m: 0.25,
    cache_create_5m_rate_per_1m: 0.25,
    cache_create_1h_rate_per_1m: 0.25,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.125,
    batch_output_rate_per_1m: 0.75,
    lifecycle_status: 'live',
    lifecycle_notes: 'Cost-efficient Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate: $0.25/$1.50, cache read $0.025, storage $1.00/1M tokens/hr. (Unpriced audio: $0.50 in / cache $0.05). Batch 50% ($0.125/$0.75). Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-3-flash-preview',
    provider: 'google',
    input_rate_per_1m: 0.50,
    output_rate_per_1m: 3.00,
    cache_read_rate_per_1m: 0.05,
    cache_create_rate_per_1m: 0.50,
    cache_create_5m_rate_per_1m: 0.50,
    cache_create_1h_rate_per_1m: 0.50,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.25,
    batch_output_rate_per_1m: 1.50,
    lifecycle_status: 'live',
    lifecycle_notes: 'Baseline Flash preview model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate: $0.50/$3.00, cache read $0.05, storage $1.00/1M tokens/hr. (Unpriced audio: $1.00 in / cache $0.10). Batch 50% ($0.25/$1.50). Confirmed no scheduled 2027 price step.'
  },
  {
    model: 'gemini-2.5-flash-lite',
    provider: 'google',
    input_rate_per_1m: 0.10,
    output_rate_per_1m: 0.40,
    cache_read_rate_per_1m: 0.01,
    cache_create_rate_per_1m: 0.10,
    cache_create_5m_rate_per_1m: 0.10,
    cache_create_1h_rate_per_1m: 0.10,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.05,
    batch_output_rate_per_1m: 0.20,
    lifecycle_status: 'deprecated',
    lifecycle_notes: 'Small cost-effective Flash-Lite model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text rate: $0.10/$0.40, cache read $0.01, storage $1.00/1M tokens/hr. (Unpriced audio: $0.30 in / cache $0.03). Retiring Oct 16, 2026 (status set to deprecated). Batch 50% ($0.05/$0.20). Confirmed no scheduled 2027 price step.'
  },

  // =========================================================================
  // 3. NEW EMBEDDING MODEL
  // =========================================================================
  {
    model: 'gemini-embedding-2',
    provider: 'google',
    input_rate_per_1m: 0.20,
    output_rate_per_1m: 0.00,
    cache_read_rate_per_1m: null,
    cache_create_rate_per_1m: null,
    cache_create_5m_rate_per_1m: null,
    cache_create_1h_rate_per_1m: null,
    input_rate_long_per_1m: null,
    output_rate_long_per_1m: null,
    cache_read_rate_long_per_1m: null,
    cache_create_rate_long_per_1m: null,
    cache_create_5m_rate_long_per_1m: null,
    cache_create_1h_rate_long_per_1m: null,
    long_context_threshold_tokens: null,
    batch_input_rate_per_1m: 0.10,
    batch_output_rate_per_1m: 0.00,
    lifecycle_status: 'live',
    lifecycle_notes: 'Multimodal embedding model (Verified live from ai.google.dev/gemini-api/docs/pricing). Text input rate only: $0.20/1M tokens, batch $0.10/1M tokens. Context caching is not supported or documented for embeddings (cache columns set to NULL). Non-text modalities on live docs unpriced in SaaSCheck: Image $0.45/1M, Audio $6.50/1M, Video $12.00/1M tokens. Confirmed no scheduled 2027 price step.'
  }
];

/**
 * Generates SQL migration script as a string for review.
 */
export function generateGeminiMigrationSQL() {
  const statements = [];
  statements.push('-- =========================================================================');
  statements.push('-- MIGRATION: GOOGLE GEMINI 10 MODELS (2 CORRECTIONS + 8 NEW MODELS)');
  statements.push('-- Single Source of Truth: ai.google.dev/gemini-api/docs/pricing');
  statements.push('-- =========================================================================\n');
  statements.push('-- Migration 069: Allow NULL cache rates for embedding / non-caching models');
  statements.push('ALTER TABLE public.model_pricing ALTER COLUMN cache_read_rate_per_1m DROP NOT NULL, ALTER COLUMN cache_create_rate_per_1m DROP NOT NULL;\n');

  for (const item of GEMINI_MODELS_DATA) {
    const sql = `
INSERT INTO public.model_pricing (
  model, provider, input_rate_per_1m, output_rate_per_1m,
  cache_read_rate_per_1m, cache_create_rate_per_1m,
  cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
  input_rate_long_per_1m, output_rate_long_per_1m,
  cache_read_rate_long_per_1m, cache_create_rate_long_per_1m,
  cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
  long_context_threshold_tokens,
  batch_input_rate_per_1m, batch_output_rate_per_1m,
  lifecycle_status, lifecycle_notes
) VALUES (
  '${item.model}',
  '${item.provider}',
  ${item.input_rate_per_1m},
  ${item.output_rate_per_1m},
  ${item.cache_read_rate_per_1m != null ? item.cache_read_rate_per_1m : 'NULL'},
  ${item.cache_create_rate_per_1m != null ? item.cache_create_rate_per_1m : 'NULL'},
  ${item.cache_create_5m_rate_per_1m != null ? item.cache_create_5m_rate_per_1m : 'NULL'},
  ${item.cache_create_1h_rate_per_1m != null ? item.cache_create_1h_rate_per_1m : 'NULL'},
  ${item.input_rate_long_per_1m != null ? item.input_rate_long_per_1m : 'NULL'},
  ${item.output_rate_long_per_1m != null ? item.output_rate_long_per_1m : 'NULL'},
  ${item.cache_read_rate_long_per_1m != null ? item.cache_read_rate_long_per_1m : 'NULL'},
  ${item.cache_create_rate_long_per_1m != null ? item.cache_create_rate_long_per_1m : 'NULL'},
  ${item.cache_create_5m_rate_long_per_1m != null ? item.cache_create_5m_rate_long_per_1m : 'NULL'},
  ${item.cache_create_1h_rate_long_per_1m != null ? item.cache_create_1h_rate_long_per_1m : 'NULL'},
  ${item.long_context_threshold_tokens != null ? item.long_context_threshold_tokens : 'NULL'},
  ${item.batch_input_rate_per_1m != null ? item.batch_input_rate_per_1m : 'NULL'},
  ${item.batch_output_rate_per_1m != null ? item.batch_output_rate_per_1m : 'NULL'},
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
  input_rate_long_per_1m = EXCLUDED.input_rate_long_per_1m,
  output_rate_long_per_1m = EXCLUDED.output_rate_long_per_1m,
  cache_read_rate_long_per_1m = EXCLUDED.cache_read_rate_long_per_1m,
  cache_create_rate_long_per_1m = EXCLUDED.cache_create_rate_long_per_1m,
  cache_create_5m_rate_long_per_1m = EXCLUDED.cache_create_5m_rate_long_per_1m,
  cache_create_1h_rate_long_per_1m = EXCLUDED.cache_create_1h_rate_long_per_1m,
  long_context_threshold_tokens = EXCLUDED.long_context_threshold_tokens,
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
export async function executeGeminiMigration() {
  console.log('--- Ensuring NULL cache rates are permitted in public.model_pricing (Migration 069) ---');
  await query(`
    ALTER TABLE public.model_pricing 
    ALTER COLUMN cache_read_rate_per_1m DROP NOT NULL, 
    ALTER COLUMN cache_create_rate_per_1m DROP NOT NULL;
  `);

  console.log('--- Executing Upserts for 10 Google Gemini Models ---');
  for (const item of GEMINI_MODELS_DATA) {
    const text = `
      INSERT INTO public.model_pricing (
        model, provider, input_rate_per_1m, output_rate_per_1m,
        cache_read_rate_per_1m, cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
        input_rate_long_per_1m, output_rate_long_per_1m,
        cache_read_rate_long_per_1m, cache_create_rate_long_per_1m,
        cache_create_5m_rate_long_per_1m, cache_create_1h_rate_long_per_1m,
        long_context_threshold_tokens,
        batch_input_rate_per_1m, batch_output_rate_per_1m,
        lifecycle_status, lifecycle_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      ON CONFLICT (model) DO UPDATE SET
        provider = EXCLUDED.provider,
        input_rate_per_1m = EXCLUDED.input_rate_per_1m,
        output_rate_per_1m = EXCLUDED.output_rate_per_1m,
        cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
        cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
        cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
        cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
        input_rate_long_per_1m = EXCLUDED.input_rate_long_per_1m,
        output_rate_long_per_1m = EXCLUDED.output_rate_long_per_1m,
        cache_read_rate_long_per_1m = EXCLUDED.cache_read_rate_long_per_1m,
        cache_create_rate_long_per_1m = EXCLUDED.cache_create_rate_long_per_1m,
        cache_create_5m_rate_long_per_1m = EXCLUDED.cache_create_5m_rate_long_per_1m,
        cache_create_1h_rate_long_per_1m = EXCLUDED.cache_create_1h_rate_long_per_1m,
        long_context_threshold_tokens = EXCLUDED.long_context_threshold_tokens,
        batch_input_rate_per_1m = EXCLUDED.batch_input_rate_per_1m,
        batch_output_rate_per_1m = EXCLUDED.batch_output_rate_per_1m,
        lifecycle_status = EXCLUDED.lifecycle_status,
        lifecycle_notes = EXCLUDED.lifecycle_notes
      RETURNING model, input_rate_per_1m, output_rate_per_1m, input_rate_long_per_1m, output_rate_long_per_1m, long_context_threshold_tokens;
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
      item.input_rate_long_per_1m,
      item.output_rate_long_per_1m,
      item.cache_read_rate_long_per_1m,
      item.cache_create_rate_long_per_1m,
      item.cache_create_5m_rate_long_per_1m,
      item.cache_create_1h_rate_long_per_1m,
      item.long_context_threshold_tokens,
      item.batch_input_rate_per_1m,
      item.batch_output_rate_per_1m,
      item.lifecycle_status,
      item.lifecycle_notes ?? null
    ];
    await query(text, values);
  }
  console.log('--- Migration Complete: 10 Google Gemini models updated/inserted ---');
}

// CLI execution entrypoint
if (process.argv[1] && process.argv[1].includes('prepare-gemini-migration.js')) {
  if (process.argv.includes('--execute')) {
    executeGeminiMigration()
      .then(() => {
        console.log('Migration executed successfully.');
        process.exit(0);
      })
      .catch((err) => {
        console.error('Migration failed:', err);
        process.exit(1);
      });
  } else {
    console.log(generateGeminiMigrationSQL());
  }
}
