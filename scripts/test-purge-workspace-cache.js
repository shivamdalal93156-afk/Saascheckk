import { query } from '../src/config/db.js';
import { purgeWorkspaceCache, writeExactCache } from '../src/services/exactCacheService.js';

async function runPurgeTest() {
  console.log('================================================================');
  console.log('PURGE WORKSPACE CACHE SCOPING TEST (FIX 2)');
  console.log('================================================================\n');

  const wsA = '00000000-0000-4000-a000-0000000000a1';
  const wsB = '00000000-0000-4000-b000-0000000000b2';

  try {
    // 1. Ensure test workspace rows exist
    await query(`INSERT INTO public.organizations (id, name, cache_eligible) VALUES ($1, $2, true) ON CONFLICT (id) DO NOTHING`, [wsA, 'Test Purge Workspace A']);
    await query(`INSERT INTO public.organizations (id, name, cache_eligible) VALUES ($1, $2, true) ON CONFLICT (id) DO NOTHING`, [wsB, 'Test Purge Workspace B']);

    // Clear pre-existing test data
    await query(`DELETE FROM public.response_cache WHERE workspace_id IN ($1, $2)`, [wsA, wsB]);

    const dummyPayloadA1 = { model: 'gpt-4o', messages: [{ role: 'user', content: 'Generic Question A1' }] };
    const dummyPayloadA2 = { model: 'gpt-4o', messages: [{ role: 'user', content: 'Generic Question A2' }] };
    const dummyPayloadB1 = { model: 'gpt-4o', messages: [{ role: 'user', content: 'Generic Question B1' }] };

    const dummyResp = { choices: [{ message: { content: 'Generic response text.' } }] };

    // 2. Insert cache entries for Workspace A and Workspace B
    await writeExactCache(wsA, dummyPayloadA1, dummyResp, 30);
    await writeExactCache(wsA, dummyPayloadA2, dummyResp, 35);
    await writeExactCache(wsB, dummyPayloadB1, dummyResp, 40);

    const countA1 = (await query(`SELECT COUNT(*)::integer FROM public.response_cache WHERE workspace_id = $1`, [wsA])).rows[0].count;
    const countB1 = (await query(`SELECT COUNT(*)::integer FROM public.response_cache WHERE workspace_id = $1`, [wsB])).rows[0].count;

    console.log(`[Pre-Purge State] Workspace A cache entries: ${countA1} | Workspace B cache entries: ${countB1}`);
    if (countA1 !== 2 || countB1 !== 1) {
      throw new Error(`Failed to seed cache rows! Expected A=2, B=1, got A=${countA1}, B=${countB1}`);
    }

    // 3. Purge Workspace A ONLY
    console.log(`\n--- Purging Workspace A (${wsA}) ---`);
    const purgeResult = await purgeWorkspaceCache(wsA);
    console.log(`Purge returned deletedCount: ${purgeResult.deletedCount}`);

    // 4. Verify Post-Purge State
    const countA2 = (await query(`SELECT COUNT(*)::integer FROM public.response_cache WHERE workspace_id = $1`, [wsA])).rows[0].count;
    const countB2 = (await query(`SELECT COUNT(*)::integer FROM public.response_cache WHERE workspace_id = $1`, [wsB])).rows[0].count;

    console.log(`[Post-Purge State] Workspace A cache entries: ${countA2} | Workspace B cache entries: ${countB2}`);

    if (countA2 !== 0) {
      throw new Error(`Workspace A purge failed! Expected 0 entries, found ${countA2}`);
    }
    if (countB2 !== countB1) {
      throw new Error(`Workspace B entries were modified! Expected ${countB1}, found ${countB2}`);
    }

    console.log('\n================================================================');
    console.log('✅ WORKSPACE PURGE TEST PASSED: Purged Workspace A completely while Workspace B remained untouched.');
    console.log('================================================================\n');

  } finally {
    // Cleanup
    await query(`DELETE FROM public.response_cache WHERE workspace_id IN ($1, $2)`, [wsA, wsB]);
    await query(`DELETE FROM public.organizations WHERE id IN ($1, $2)`, [wsA, wsB]);
  }
}

runPurgeTest()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ PURGE TEST FAILED:', err.message);
    process.exit(1);
  });
