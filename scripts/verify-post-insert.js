import { query, pool } from '../src/config/db.js';

async function check() {
  const opus = await query("SELECT * FROM public.model_pricing WHERE model = 'claude-opus-5-5'");
  const astra = await query("SELECT * FROM public.model_pricing WHERE model = 'gpt-6-astra'");
  console.log('=== CLAUDE-OPUS-5-5 ROW ===');
  console.log(JSON.stringify(opus.rows[0], null, 2));
  console.log('\n=== GPT-6-ASTRA ROW ===');
  console.log(JSON.stringify(astra.rows[0], null, 2));
  await pool.end();
}

check().catch(console.error);
