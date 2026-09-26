/**
 * Prepared Migration Script: Migration 070 - Fast Mode Pricing & served_speed Tracking
 * 
 * NOTE: As requested by the user, this script is PREPARED ONLY.
 * It will NOT execute writes against the production database without explicit user approval.
 */

import { query, pool } from '../src/config/db.js';

export const FAST_MODE_MODELS_DATA = [
  {
    model: 'claude-opus-5-5',
    input_rate_fast_per_1m: 8.0,
    output_rate_fast_per_1m: 40.0
  },
  {
    model: 'claude-opus-5',
    input_rate_fast_per_1m: 10.0,
    output_rate_fast_per_1m: 50.0
  },
  {
    model: 'claude-opus-4.8',
    input_rate_fast_per_1m: 10.0,
    output_rate_fast_per_1m: 50.0
  },
  {
    model: 'claude-opus-4-8',
    input_rate_fast_per_1m: 10.0,
    output_rate_fast_per_1m: 50.0
  }
];

export function generateFastModeMigrationSQL() {
  return `
-- Migration 070: Add Fast Mode Pricing to model_pricing and served_speed to prompt_logs
ALTER TABLE public.model_pricing
  ADD COLUMN IF NOT EXISTS input_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS output_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL;

COMMENT ON COLUMN public.model_pricing.input_rate_fast_per_1m IS 'Fast mode input token rate per 1M tokens (e.g. Anthropic speed: "fast"). NULL if not supported.';
COMMENT ON COLUMN public.model_pricing.output_rate_fast_per_1m IS 'Fast mode output token rate per 1M tokens (e.g. Anthropic speed: "fast"). NULL if not supported.';

UPDATE public.model_pricing
SET 
  input_rate_fast_per_1m = 8.0000,
  output_rate_fast_per_1m = 40.0000
WHERE model = 'claude-opus-5-5';

UPDATE public.model_pricing
SET 
  input_rate_fast_per_1m = 10.0000,
  output_rate_fast_per_1m = 50.0000
WHERE model IN ('claude-opus-5', 'claude-opus-4.8', 'claude-opus-4-8');

ALTER TABLE public.prompt_logs
  ADD COLUMN IF NOT EXISTS served_speed TEXT DEFAULT NULL;

COMMENT ON COLUMN public.prompt_logs.served_speed IS 'Actual served inference speed returned in provider response usage object (e.g. "fast" or "standard"). NULL if not reported.';
  `.trim();
}

/**
 * Execution function - ONLY CALLABLE AFTER EXPLICIT USER APPROVAL.
 */
export async function executeFastModeMigration() {
  console.log('--- Executing Migration 070 (Fast Mode Pricing & served_speed Tracking) ---');
  
  await query(`
    ALTER TABLE public.model_pricing
      ADD COLUMN IF NOT EXISTS input_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS output_rate_fast_per_1m NUMERIC(10, 4) DEFAULT NULL;
  `);

  for (const item of FAST_MODE_MODELS_DATA) {
    await query(
      `UPDATE public.model_pricing 
       SET input_rate_fast_per_1m = $1, output_rate_fast_per_1m = $2 
       WHERE model = $3`,
      [item.input_rate_fast_per_1m, item.output_rate_fast_per_1m, item.model]
    );
  }

  await query(`
    ALTER TABLE public.prompt_logs
      ADD COLUMN IF NOT EXISTS served_speed TEXT DEFAULT NULL;
  `);

  console.log('--- Migration 070 Executed Successfully ---');
}

// CLI execution entrypoint
if (process.argv[1] && process.argv[1].includes('prepare-fast-mode-migration.js')) {
  if (process.argv.includes('--execute')) {
    executeFastModeMigration()
      .then(() => {
        console.log('Migration executed successfully.');
        process.exit(0);
      })
      .catch((err) => {
        console.error('Migration failed:', err);
        process.exit(1);
      });
  } else {
    console.log(generateFastModeMigrationSQL());
  }
}
