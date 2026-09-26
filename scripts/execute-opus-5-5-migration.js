import { query, pool } from '../src/config/db.js';

async function executeMigration() {
  console.log('--- Executing INSERT for claude-opus-5-5 ---');
  const sql = `
    INSERT INTO public.model_pricing (
      model,
      provider,
      input_rate_per_1m,
      output_rate_per_1m,
      cache_read_rate_per_1m,
      cache_create_rate_per_1m,
      cache_create_5m_rate_per_1m,
      cache_create_1h_rate_per_1m,
      input_rate_peak,
      output_rate_peak,
      cache_read_rate_peak,
      lifecycle_status,
      lifecycle_notes
    ) VALUES (
      'claude-opus-5-5',
      'anthropic',
      4.0000,
      20.0000,
      0.2000,
      5.0000,
      5.0000,
      8.0000,
      null,
      null,
      null,
      'live',
      'Claude 5.5 generation flagship model with adaptive reasoning and fast mode support ($8/$40)'
    )
    ON CONFLICT (model) DO UPDATE SET
      provider = EXCLUDED.provider,
      input_rate_per_1m = EXCLUDED.input_rate_per_1m,
      output_rate_per_1m = EXCLUDED.output_rate_per_1m,
      cache_read_rate_per_1m = EXCLUDED.cache_read_rate_per_1m,
      cache_create_rate_per_1m = EXCLUDED.cache_create_rate_per_1m,
      cache_create_5m_rate_per_1m = EXCLUDED.cache_create_5m_rate_per_1m,
      cache_create_1h_rate_per_1m = EXCLUDED.cache_create_1h_rate_per_1m,
      input_rate_peak = EXCLUDED.input_rate_peak,
      output_rate_peak = EXCLUDED.output_rate_peak,
      cache_read_rate_peak = EXCLUDED.cache_read_rate_peak,
      lifecycle_status = EXCLUDED.lifecycle_status,
      lifecycle_notes = EXCLUDED.lifecycle_notes
    RETURNING *;
  `;

  const insertRes = await query(sql);
  console.log('Insert Result:');
  console.log(JSON.stringify(insertRes.rows[0], null, 2));

  console.log('\n--- Verifying gpt-6-astra row is untouched ---');
  const astraRes = await query("SELECT * FROM public.model_pricing WHERE model = 'gpt-6-astra'");
  console.log('Astra Row:');
  console.log(JSON.stringify(astraRes.rows[0], null, 2));

  await pool.end();
  process.exit(0);
}

executeMigration().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
