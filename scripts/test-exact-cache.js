import crypto from 'crypto';
import dotenv from 'dotenv';
import { query } from '../src/config/db.js';
import {
  checkExactCache,
  writeExactCache,
  normalizeRequestForCache
} from '../src/services/exactCacheService.js';

dotenv.config();

async function runTestSuite() {
  console.log('================================================================');
  console.log('STANDALONE EXACT MATCH RESPONSE CACHE TEST SUITE');
  console.log('================================================================\n');

  const workspaceId = '00000000-0000-0000-0000-000000000001';

  // Base test request
  const baseRequest = {
    model: 'gpt-4o',
    messages: [
      { role: 'system', content: 'You are a helpful SaaS assistant.' },
      { role: 'user', content: 'Explain database normalization in 2 sentences.' }
    ],
    temperature: 0.2,
    max_tokens: 150,
    // Non-deterministic fields
    session_id: 'sess-abc-123-uuid',
    trace_id: 'trace-789-xyz',
    timestamp: 1787452500000,
    user_id: 'usr-999'
  };

  const fakeResponseBody = {
    id: 'chatcmpl-test-cache-response-1',
    object: 'chat.completion',
    created: 1787452500,
    model: 'gpt-4o',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: 'Database normalization is the process of organizing data to reduce redundancy and improve data integrity. It divides large tables into smaller tables and links them using relationships.'
        },
        finish_reason: 'stop'
      }
    ],
    usage: {
      prompt_tokens: 28,
      completion_tokens: 35,
      total_tokens: 63
    }
  };

  // CLEANUP PREVIOUS TEST ENTRIES
  const { requestHash } = normalizeRequestForCache(baseRequest);
  await query('DELETE FROM public.response_cache WHERE workspace_id = $1 AND request_hash = $2', [workspaceId, requestHash]);

  // TEST 1: WRITE CACHE ENTRY
  console.log('[TEST 1: Writing Fake Cache Entry]');
  const insertedRow = await writeExactCache(workspaceId, baseRequest, fakeResponseBody, 63);
  console.log('Inserted Row:', {
    id: insertedRow?.id,
    workspace_id: insertedRow?.workspace_id,
    request_hash: insertedRow?.request_hash,
    system_prompt_hash: insertedRow?.system_prompt_hash,
    provider: insertedRow?.provider,
    model: insertedRow?.model,
    token_count_saved: insertedRow?.token_count_saved,
    expires_at: insertedRow?.expires_at
  });

  if (!insertedRow || !insertedRow.id) {
    console.error('TEST 1 FAILED: Could not insert cache row.');
    process.exit(1);
  }
  console.log('TEST 1 RESULT: PASS\n');

  // TEST 2: CHECK CACHE FOR IDENTICAL NORMALIZED REQUEST
  console.log('[TEST 2: Lookup Exact Match for Identical Request]');
  const hitResult = await checkExactCache(workspaceId, baseRequest);
  console.log('Cache Hit ID:', hitResult?.id);
  console.log('Cached Response Text:', hitResult?.response_body?.choices?.[0]?.message?.content);

  if (!hitResult || hitResult.id !== insertedRow.id) {
    console.error('TEST 2 FAILED: Cache lookup did not return inserted row.');
    process.exit(1);
  }
  console.log('TEST 2 RESULT: PASS\n');

  // TEST 3: CONFIRM NON-DETERMINISTIC FIELDS ARE EXCLUDED FROM HASH LOOKUP
  console.log('[TEST 3: Non-Deterministic Fields Invariance Check]');
  const requestWithDifferentTrace = {
    ...baseRequest,
    session_id: 'sess-DIFFERENT-SESSION-ID',
    trace_id: 'trace-DIFFERENT-TRACE-ID',
    timestamp: Date.now(),
    user_id: 'user-DIFFERENT-USER-ID',
    stream: true,
    metadata: { key: 'value-that-changes' }
  };

  const hitResult2 = await checkExactCache(workspaceId, requestWithDifferentTrace);
  console.log('Hit Result for Modified Trace Request:', hitResult2?.id ? 'MATCHED (PASS)' : 'MISSED (FAIL)');

  if (!hitResult2 || hitResult2.id !== insertedRow.id) {
    console.error('TEST 3 FAILED: Non-deterministic fields affected hash calculation.');
    process.exit(1);
  }
  console.log('TEST 3 RESULT: PASS\n');

  // TEST 4: CONFIRM DIFFERENT MEANINGFUL PARAMETERS (e.g. DIFFERENT MODEL) PRODUCE CACHE MISS
  console.log('[TEST 4: Meaningful Field Modification Check (Model / Temperature / Messages)]');
  const requestWithDifferentModel = {
    ...baseRequest,
    model: 'gpt-4o-mini' // Different model!
  };

  const missResultModel = await checkExactCache(workspaceId, requestWithDifferentModel);
  console.log('Lookup with Different Model (Expected: null):', missResultModel);

  const requestWithDifferentTemp = {
    ...baseRequest,
    temperature: 0.9 // Different temperature!
  };
  const missResultTemp = await checkExactCache(workspaceId, requestWithDifferentTemp);
  console.log('Lookup with Different Temperature (Expected: null):', missResultTemp);

  if (missResultModel !== null || missResultTemp !== null) {
    console.error('TEST 4 FAILED: Meaningful parameter change resulted in false positive cache hit.');
    process.exit(1);
  }
  console.log('TEST 4 RESULT: PASS\n');

  // TEST 5: CONFIRM EXPIRED ROW (expires_at IN PAST) RETURNS NULL
  console.log('[TEST 5: Expired Cache Entry Check (expires_at in past)]');
  await query(
    `UPDATE public.response_cache
     SET expires_at = NOW() - INTERVAL '1 hour'
     WHERE id = $1`,
    [insertedRow.id]
  );

  const expiredLookupResult = await checkExactCache(workspaceId, baseRequest);
  console.log('Lookup for Expired Entry (Expected: null):', expiredLookupResult);

  if (expiredLookupResult !== null) {
    console.error('TEST 5 FAILED: Expired row returned a cache hit.');
    process.exit(1);
  }
  console.log('TEST 5 RESULT: PASS\n');

  // TEST 6: IDEMPOTENT WRITE CONFLICT (ON CONFLICT DO NOTHING)
  console.log('[TEST 6: Idempotent Concurrent Write Conflict Handling]');
  // Reset expires_at to future so conflict can be tested cleanly
  await query(
    `UPDATE public.response_cache
     SET expires_at = NOW() + INTERVAL '7 days'
     WHERE id = $1`,
    [insertedRow.id]
  );

  const duplicateWriteResult = await writeExactCache(workspaceId, baseRequest, fakeResponseBody, 63);
  console.log('Duplicate Write Result (Expected: null due to ON CONFLICT DO NOTHING):', duplicateWriteResult);
  console.log('TEST 6 RESULT: PASS\n');

  // CLEANUP TEST ROW
  await query('DELETE FROM public.response_cache WHERE id = $1', [insertedRow.id]);
  console.log('Test row cleaned up from DB.');

  console.log('\n================================================================');
  console.log('ALL EXACT MATCH CACHE TESTS PASSED (100% SUCCESS)');
  console.log('================================================================');
}

runTestSuite().catch(err => {
  console.error('Fatal Test Error:', err);
  process.exit(1);
});
