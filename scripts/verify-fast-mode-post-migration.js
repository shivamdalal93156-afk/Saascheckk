import { query } from '../src/config/db.js';

async function verify() {
  console.log('=== 1. FAST MODE MODEL PRICING SPOT CHECK ===');
  const modelsRes = await query(`
    SELECT model, provider, input_rate_per_1m, output_rate_per_1m, input_rate_fast_per_1m, output_rate_fast_per_1m
    FROM public.model_pricing
    WHERE model IN ('claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4.8')
    ORDER BY model ASC
  `);
  console.table(modelsRes.rows);

  console.log('=== 2. ALL OTHER ANTHROPIC MODELS CHECK (MUST BE NULL) ===');
  const otherAnthropic = await query(`
    SELECT model, input_rate_per_1m, output_rate_per_1m, input_rate_fast_per_1m, output_rate_fast_per_1m
    FROM public.model_pricing
    WHERE provider = 'anthropic' AND model NOT IN ('claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4.8')
    ORDER BY model ASC
  `);
  console.table(otherAnthropic.rows);

  console.log('=== 3. PROMPT_LOGS SERVED_SPEED COLUMN DEFINITION ===');
  const colRes = await query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_name = 'prompt_logs' AND column_name = 'served_speed'
  `);
  console.table(colRes.rows);

  console.log('=== 4. HISTORICAL PROMPT_LOGS SERVED_SPEED CHECK ===');
  const histRes = await query(`
    SELECT COUNT(1) as total_historical_rows, 
           COUNT(served_speed) as non_null_served_speed_count
    FROM public.prompt_logs
  `);
  console.table(histRes.rows);

  process.exit(0);
}

verify().catch(err => {
  console.error('Verification failed:', err);
  process.exit(1);
});
