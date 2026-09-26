import { query, pool } from '../src/config/db.js';

async function main() {
  console.log('=== AUDITING POST-MIGRATION STATE IN public.model_pricing ===\n');

  // 1. Spot-check claude-fable-5.1 and claude-opus-4.6
  const spotCheck = await query(`
    SELECT model, provider, input_rate_per_1m, output_rate_per_1m, 
           cache_read_rate_per_1m, cache_create_5m_rate_per_1m, cache_create_1h_rate_per_1m,
           batch_input_rate_per_1m, batch_output_rate_per_1m,
           lifecycle_status, lifecycle_notes
    FROM public.model_pricing
    WHERE model IN ('claude-fable-5.1', 'claude-opus-4.6')
    ORDER BY model;
  `);

  console.log('1. SPOT-CHECK: claude-fable-5.1 and claude-opus-4.6:');
  for (const row of spotCheck.rows) {
    console.log(JSON.stringify(row, null, 2));
  }

  // 2. Confirm Mythos models are genuinely ABSENT
  const mythosCheck = await query(`
    SELECT model FROM public.model_pricing WHERE model ILIKE '%mythos%';
  `);

  console.log('\n2. MYTHOS ABSENCE CHECK:');
  console.log(`Found ${mythosCheck.rows.length} Mythos models (expected 0):`, mythosCheck.rows);

  // 3. Check all 11 models
  const all11 = await query(`
    SELECT model, input_rate_per_1m, output_rate_per_1m, cache_read_rate_per_1m,
           batch_input_rate_per_1m, batch_output_rate_per_1m, lifecycle_status
    FROM public.model_pricing
    WHERE model IN (
      'claude-fable-5.1', 'claude-opus-4.8', 'claude-opus-4.7', 'claude-opus-4.6',
      'claude-opus-4.5', 'claude-opus-4.1', 'claude-opus-4', 'claude-sonnet-4.6',
      'claude-sonnet-4.5', 'claude-sonnet-4', 'claude-haiku-3.5'
    )
    ORDER BY model;
  `);

  console.log(`\n3. ALL 11 CLAUDE MODELS IN DB (Count: ${all11.rows.length}/11):`);
  for (const row of all11.rows) {
    console.log(`- ${row.model.padEnd(20)}: In=$${row.input_rate_per_1m} | Out=$${row.output_rate_per_1m} | CacheRead=$${row.cache_read_rate_per_1m} | BatchIn=$${row.batch_input_rate_per_1m} | BatchOut=$${row.batch_output_rate_per_1m} | Status=${row.lifecycle_status}`);
  }

  await pool.end();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
