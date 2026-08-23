import crypto from 'crypto';
import dotenv from 'dotenv';
import { query } from '../src/config/db.js';
import {
  checkExactCache,
  checkSemanticCache,
  writeSemanticCache,
  extractSystemPrompt,
  normalizeRequestForCache
} from '../src/services/exactCacheService.js';

dotenv.config();

async function runSemanticTestSuite() {
  console.log('================================================================');
  console.log('STANDALONE SEMANTIC RESPONSE CACHE TEST SUITE');
  console.log('================================================================\n');

  const workspaceIdA = '11111111-1111-1111-1111-111111111111';
  const workspaceIdB = '22222222-2222-2222-2222-222222222222'; // Different workspace for tenant isolation

  const systemPromptA = 'You are a senior PostgreSQL DBA specialized in query performance and database indexing.';
  const systemPromptB = 'You are a chef specializing in traditional Italian cuisine.'; // Different persona/system prompt

  const cachedQueryText = 'How do I optimize PostgreSQL database queries for high concurrency?';

  const cachedRequest = {
    model: 'gpt-4o',
    messages: [
      { role: 'system', content: systemPromptA },
      { role: 'user', content: cachedQueryText }
    ],
    temperature: 0.2,
    max_tokens: 200
  };

  const fakeResponseBody = {
    id: 'chatcmpl-semantic-cache-test-1',
    object: 'chat.completion',
    model: 'gpt-4o',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: 'To optimize PostgreSQL queries under high concurrency: 1. Ensure appropriate indexes (B-tree/BRIN/GIN) exist on join and filter columns. 2. Tune work_mem, max_connections, and connection pooling (PgBouncer) to avoid backend process thrashing.'
        },
        finish_reason: 'stop'
      }
    ],
    usage: { prompt_tokens: 35, completion_tokens: 50, total_tokens: 85 }
  };

  const { requestHash, systemPromptHash: systemPromptHashA } = normalizeRequestForCache(cachedRequest);
  const systemPromptHashB = crypto.createHash('sha256').update(systemPromptB).digest('hex');

  // CLEANUP ANY PREVIOUS TEST ENTRIES
  await query('DELETE FROM public.response_cache WHERE workspace_id IN ($1, $2)', [workspaceIdA, workspaceIdB]);

  // STEP 1: INSERT REAL CACHE ENTRY WITH VECTOR EMBEDDING
  console.log('[STEP 1: Inserting Real Cache Entry with Vector Embedding]');
  console.log(`Original Cached Query: "${cachedQueryText}"`);
  const insertedRow = await writeSemanticCache(workspaceIdA, cachedRequest, fakeResponseBody, 85);

  if (!insertedRow || !insertedRow.id) {
    console.error('STEP 1 FAILED: Could not insert semantic cache row.');
    process.exit(1);
  }
  console.log(`Cache Row Inserted (ID: ${insertedRow.id})\n`);

  // STEP 2: TEST 4 PARAPHRASE-DISTANCE TEST CASES AND REPORT ACTUAL SIMILARITY SCORES
  console.log('================================================================');
  console.log('[STEP 2: Evaluating 4 Paraphrase-Distance Cases (Actual Scores)]');
  console.log('================================================================\n');

  const testCases = [
    {
      label: 'Case 1 (Near-identical rewording)',
      query: 'How to optimize PostgreSQL DB queries for high concurrency?'
    },
    {
      label: 'Case 2 (Moderate rewording)',
      query: 'What are best practices for tuning Postgres query performance under heavy load?'
    },
    {
      label: 'Case 3 (Same topic, different question)',
      query: 'How do I set up replication and failover in PostgreSQL?'
    },
    {
      label: 'Case 4 (Unrelated question)',
      query: 'What is the recipe for authentic Italian carbonara pasta?'
    }
  ];

  for (const tc of testCases) {
    // Confirm Exact Cache returns MISS first
    const exactHit = await checkExactCache(workspaceIdA, {
      ...cachedRequest,
      messages: [
        { role: 'system', content: systemPromptA },
        { role: 'user', content: tc.query }
      ]
    });

    // Run Semantic Cache with 0.0 threshold to inspect the RAW computed similarity score
    const rawSemanticResult = await checkSemanticCache(workspaceIdA, systemPromptHashA, tc.query, 0.0);
    const score = rawSemanticResult ? rawSemanticResult.similarityScore : 0.0;

    console.log(`${tc.label}:`);
    console.log(`  Query: "${tc.query}"`);
    console.log(`  Tier 1 Exact Cache Match: ${exactHit ? 'HIT' : 'MISS (Expected)'}`);
    console.log(`  RAW Computed Cosine Similarity Score: ${score.toFixed(4)} (${(score * 100).toFixed(2)}% similarity)`);
    console.log(`  Semantic Hit at 0.85 Threshold: ${score >= 0.85 ? 'HIT' : 'MISS'}\n`);
  }

  // STEP 3: TENANT ISOLATION CHECK (DIFFERENT WORKSPACE_ID)
  console.log('================================================================');
  console.log('[STEP 3: Tenant Isolation Check (Different Workspace ID)]');
  console.log('================================================================');

  const nearIdenticalQuery = 'How to optimize PostgreSQL DB queries for high concurrency?';
  const tenantIsolationResult = await checkSemanticCache(workspaceIdB, systemPromptHashA, nearIdenticalQuery, 0.70);

  console.log(`Workspace B (Different Tenant) Lookup Result:`, tenantIsolationResult);
  if (tenantIsolationResult === null) {
    console.log('RESULT: PASS (Tenant isolation verified — returns NULL for different workspace_id)\n');
  } else {
    console.error('RESULT: FAIL (Tenant isolation breached! Returned data across workspaces)');
    process.exit(1);
  }

  // STEP 4: PERSONA / CONTEXT ISOLATION CHECK (DIFFERENT SYSTEM_PROMPT_HASH)
  console.log('================================================================');
  console.log('[STEP 4: Persona/Context Isolation Check (Different System Prompt Hash)]');
  console.log('================================================================');

  const personaIsolationResult = await checkSemanticCache(workspaceIdA, systemPromptHashB, nearIdenticalQuery, 0.70);

  console.log(`System Prompt B (Different Persona) Lookup Result:`, personaIsolationResult);
  if (personaIsolationResult === null) {
    console.log('RESULT: PASS (Persona isolation verified — returns NULL for different system_prompt_hash)\n');
  } else {
    console.error('RESULT: FAIL (Persona isolation breached! Returned data across different system prompts)');
    process.exit(1);
  }

  // STEP 5: CLEANUP TEST ROWS
  await query('DELETE FROM public.response_cache WHERE id = $1', [insertedRow.id]);
  console.log('Test row cleaned up from DB.');

  console.log('\n================================================================');
  console.log('ALL SEMANTIC RESPONSE CACHE TESTS PASSED SUCCESSFULLY');
  console.log('================================================================');
}

runSemanticTestSuite().catch(err => {
  console.error('Fatal Semantic Test Error:', err);
  process.exit(1);
});
