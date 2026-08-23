import dotenv from 'dotenv';
import { query } from '../src/config/db.js';
import {
  isCacheEligible,
  DEFAULT_MAX_CACHE_TOKENS
} from '../src/services/cacheEligibilityService.js';

dotenv.config();

async function runEligibilityTestSuite() {
  console.log('================================================================');
  console.log('STANDALONE CACHE ELIGIBILITY GATE TEST SUITE');
  console.log('================================================================\n');

  const testWorkspaceId = '33333333-3333-3333-3333-333333333333';

  // Seed test workspace with cache_eligible = true for testing
  await query(`
    INSERT INTO public.organizations (id, name, cache_eligible)
    VALUES ($1, 'Test Eligible Workspace', true)
    ON CONFLICT (id) DO UPDATE SET cache_eligible = true;
  `, [testWorkspaceId]);

  // TEST 1: WORKSPACE NOT OPTED IN (cache_eligible = false)
  console.log('[TEST 1: Rule 1 - Workspace Not Opted In (workspaces.cache_eligible = false)]');
  const res1 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: false, // Workspace not opted in
    requestBody: {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'What is the capital of France?' }]
    }
  });

  console.log('Result:', res1);
  if (!res1.eligible && res1.reason.includes('workspaces.cache_eligible = false')) {
    console.log('TEST 1 RESULT: PASS\n');
  } else {
    console.error('TEST 1 FAILED: Did not block non-opted-in workspace.');
    process.exit(1);
  }

  // TEST 2: TASK CATEGORY EXCLUSION (Category !== 'general')
  console.log('[TEST 2: Rule 2 - Non-General Task Category Exclusion (Debugging / Code)]');
  const res2 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gpt-4o',
      messages: [
        { role: 'user', content: 'TypeError: Cannot read properties of null (reading "map") in src/components/Dashboard.tsx' }
      ]
    }
  });

  console.log('Result:', res2);
  if (!res2.eligible && res2.category === 'debugging' && res2.reason.includes("Task category 'debugging' is excluded")) {
    console.log('TEST 2 RESULT: PASS\n');
  } else {
    console.error('TEST 2 FAILED: Did not block technical debugging category task.');
    process.exit(1);
  }

  // TEST 3: MESSAGE COUNT > 4 EXCLUSION
  console.log('[TEST 3: Rule 3 - Message Count > 4 Exclusion]');
  const res3 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are an AI assistant.' },
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi! How can I help?' },
        { role: 'user', content: 'What is 2+2?' },
        { role: 'assistant', content: '4' } // 5 messages total!
      ]
    }
  });

  console.log('Result:', res3);
  if (!res3.eligible && res3.reason.includes('Message count (5) exceeds maximum cacheable threshold of 4 messages')) {
    console.log('TEST 3 RESULT: PASS\n');
  } else {
    console.error('TEST 3 FAILED: Did not block >4 messages.');
    process.exit(1);
  }

  // TEST 4: TOKEN COUNT > 8000 CEILING EXCLUSION
  console.log('[TEST 4: Rule 4 - Token Count > 8000 Ceiling Exclusion]');
  const largePrompt = 'Word '.repeat(10000); // ~10,000 tokens
  const res4 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: largePrompt }]
    }
  });

  console.log('Result:', res4);
  if (!res4.eligible && res4.reason.includes('exceeds semantic cache ceiling of 8000 tokens')) {
    console.log('TEST 4 RESULT: PASS\n');
  } else {
    console.error('TEST 4 FAILED: Did not block >8000 token payload.');
    process.exit(1);
  }

  // TEST 5: TOOL / FUNCTION DEFINITIONS EXCLUSION
  console.log('[TEST 5: Rule 5 - Tool / Function Definitions Exclusion]');
  const res5 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'What is the weather in Tokyo?' }],
      tools: [
        {
          type: 'function',
          function: { name: 'get_weather', description: 'Get weather by city' }
        }
      ]
    }
  });

  console.log('Result:', res5);
  if (!res5.eligible && res5.reason.includes('includes tool or function definitions')) {
    console.log('TEST 5 RESULT: PASS\n');
  } else {
    console.error('TEST 5 FAILED: Did not block request with tools parameter.');
    process.exit(1);
  }

  // TEST 6: TOOL RESULT / FUNCTION MESSAGE ROLES EXCLUSION
  console.log('[TEST 6: Rule 6 - Tool Result / Function Message Roles Exclusion]');
  const res6 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gpt-4o',
      messages: [
        { role: 'user', content: 'Check weather' },
        { role: 'tool', content: '{"temp": 72}' } // 'tool' role!
      ]
    }
  });

  console.log('Result:', res6);
  if (!res6.eligible && res6.reason.includes("uses excluded tool/function role 'tool'")) {
    console.log('TEST 6 RESULT: PASS\n');
  } else {
    console.error('TEST 6 FAILED: Did not block request with tool role message.');
    process.exit(1);
  }

  // TEST 7: EXTENDED REASONING / THINKING MODE EXCLUSION (Gemini / Anthropic / OpenAI)
  console.log('[TEST 7: Rule 7 - Extended Reasoning / Thinking Mode Exclusion]');
  const geminiThinkingRes = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'gemini-3.6-flash',
      messages: [{ role: 'user', content: 'What is relativity?' }],
      generationConfig: { thinkingConfig: { thinkingBudget: -1 } }
    }
  });

  const anthropicThinkingRes = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true,
    requestBody: {
      model: 'claude-3-7-sonnet-20250219',
      messages: [{ role: 'user', content: 'What is relativity?' }],
      thinking: { type: 'enabled', budget_tokens: 1024 }
    }
  });

  console.log('Gemini Thinking Result:', geminiThinkingRes);
  console.log('Anthropic Thinking Result:', anthropicThinkingRes);

  if (!geminiThinkingRes.eligible && !anthropicThinkingRes.eligible) {
    console.log('TEST 7 RESULT: PASS (Extended thinking/reasoning requests blocked 100%)\n');
  } else {
    console.error('TEST 7 FAILED: Extended thinking request was incorrectly allowed.');
    process.exit(1);
  }

  // TEST 8: POSITIVE TEST - GENUINELY ELIGIBLE REQUEST PASSES
  console.log('[TEST 8: Positive Test - Genuinely Eligible Request Passes]');
  const res8 = await isCacheEligible({
    workspaceId: testWorkspaceId,
    cacheEligibleOverride: true, // Opted in
    requestBody: {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Summarize the benefits of solar energy in 3 bullet points.' }
      ],
      temperature: 0.7,
      max_tokens: 150
    }
  });

  console.log('Result:', res8);
  if (res8.eligible && res8.category === 'general' && res8.reason.includes('passes all cache eligibility rules')) {
    console.log('TEST 8 RESULT: PASS\n');
  } else {
    console.error('TEST 8 FAILED: Eligible request was incorrectly blocked.');
    process.exit(1);
  }

  // CLEANUP TEST WORKSPACE ROW
  await query('DELETE FROM public.organizations WHERE id = $1', [testWorkspaceId]);
  console.log('Test workspace row cleaned up from DB.');

  console.log('\n================================================================');
  console.log('ALL CACHE ELIGIBILITY GATE TESTS PASSED (100% SUCCESS)');
  console.log('================================================================');
}

runEligibilityTestSuite().catch(err => {
  console.error('Fatal Eligibility Test Error:', err);
  process.exit(1);
});
