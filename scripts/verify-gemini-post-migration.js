import { query, pool } from '../src/config/db.js';

async function runSpotCheck() {
  console.log('=== ITEM 3: SPOT-CHECK REAL QUERY FOR TARGET MODELS ===');
  const targetRes = await query(`
    SELECT 
      model, provider, 
      input_rate_per_1m, output_rate_per_1m, 
      cache_read_rate_per_1m, cache_create_rate_per_1m,
      input_rate_long_per_1m, output_rate_long_per_1m,
      cache_read_rate_long_per_1m, cache_create_rate_long_per_1m,
      long_context_threshold_tokens,
      batch_input_rate_per_1m, batch_output_rate_per_1m,
      lifecycle_status
    FROM public.model_pricing
    WHERE model IN ('gemini-3.1-pro-preview', 'gemini-2.5-pro', 'gemini-embedding-2')
    ORDER BY model;
  `);

  console.log(JSON.stringify(targetRes.rows, null, 2));

  for (const row of targetRes.rows) {
    if (row.model === 'gemini-embedding-2') {
      console.log(`\n[gemini-embedding-2 Check]`);
      console.log(`cache_read_rate_per_1m: ${row.cache_read_rate_per_1m} (Strictly === null: ${row.cache_read_rate_per_1m === null})`);
      console.log(`cache_create_rate_per_1m: ${row.cache_create_rate_per_1m} (Strictly === null: ${row.cache_create_rate_per_1m === null})`);
    } else {
      console.log(`\n[${row.model} Long-Context Check]`);
      console.log(`<=200k base: $${row.input_rate_per_1m} / $${row.output_rate_per_1m}, cache read: $${row.cache_read_rate_per_1m}`);
      console.log(`>200k long: $${row.input_rate_long_per_1m} / $${row.output_rate_long_per_1m}, cache read: $${row.cache_read_rate_long_per_1m}`);
      console.log(`Threshold: ${row.long_context_threshold_tokens} tokens`);
    }
  }

  console.log('\n=== ITEM 4: AUDIT ALL GOOGLE / GEMINI ROWS IN MODEL_PRICING ===');
  const allGemini = await query(`
    SELECT model, provider, input_rate_per_1m, output_rate_per_1m, lifecycle_status, effective_from
    FROM public.model_pricing
    WHERE provider = 'google' OR model LIKE '%gemini%'
    ORDER BY model;
  `);

  console.table(allGemini.rows);
  console.log(`Total Google / Gemini models in table: ${allGemini.rows.length}`);

  await pool.end();
}

runSpotCheck().catch((err) => {
  console.error(err);
  process.exit(1);
});
