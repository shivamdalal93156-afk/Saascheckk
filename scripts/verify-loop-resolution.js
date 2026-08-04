import { pool } from '../src/config/db.js';
import { detectLoop, evaluateContinuationAndBreakout } from '../src/services/loopDetector.js';
import { verifyGrounding } from '../src/services/groundingCheck.js';
import { updateSessionStateGraph, parseResolutionResponse } from '../src/services/suggestionGenerator.js';

// Setup mock global fetch to intercept embeddings and chat completions for testing
const originalFetch = globalThis.fetch;

let lastMockEmbeddingText = '';
let mockEmbeddingVector = Array(1536).fill(0.1);
let lastMockChatPrompt = '';
let mockChatResponseText = '';

globalThis.fetch = async (url, options) => {
  const urlStr = String(url);
  if (urlStr.includes('api.openai.com/v1/embeddings') || urlStr.includes('embedContent')) {
    const body = JSON.parse(options.body);
    lastMockEmbeddingText = body.input || body.content?.parts?.[0]?.text;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ embedding: mockEmbeddingVector }],
        embedding: { values: mockEmbeddingVector }
      })
    };
  }
  
  if (urlStr.includes('api.deepseek.com/chat/completions')) {
    const body = JSON.parse(options.body);
    lastMockChatPrompt = JSON.stringify(body.messages);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: mockChatResponseText } }]
      })
    };
  }

  if (urlStr.includes('generativelanguage.googleapis.com')) {
    const body = JSON.parse(options.body);
    let text = mockChatResponseText;
    if (!text) {
      if (body.systemInstruction?.parts?.[0]?.text?.includes('state-graph')) {
        text = JSON.stringify({ supersedes: true, superseded_node_id: "1" });
      } else {
        text = JSON.stringify({
          resolved_prompt: "Run scripts/migrate.js and check connection pool.query",
          failed_reason: "Repetitive database queries",
          estimated_tokens_saved: 12000,
          estimated_cost_saved: 0.05
        });
      }
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text }]
          },
          finishReason: 'STOP',
          index: 0
        }]
      })
    };
  }

  return originalFetch(url, options);
};

async function main() {
  console.log('=== SaaSCheck Loop Resolution & State-Graph Verification ===\n');
  let testPassed = true;

  try {
    // ----------------------------------------------------
    // TEST 1: Grounding Checks (Non-LLM)
    // ----------------------------------------------------
    console.log('--- Test 1: Mechanical Grounding Checks ---');
    const sourceText = 'Developer is trying to run database migrations using scripts/migrate.js but gets database connection error on pool.query.';
    
    // Fully grounded
    const valid1 = verifyGrounding('Run scripts/migrate.js and check connection pool.query', sourceText);
    if (!valid1) {
      console.error('[FAIL] Grounded prompt was marked as ungrounded.');
      testPassed = false;
    } else {
      console.log('[PASS] Grounded prompt correctly approved.');
    }

    // Ungrounded (introduces external package name / file name)
    const valid2 = verifyGrounding('Install pg-connection-string and edit config.json', sourceText);
    if (valid2) {
      console.error('[FAIL] Ungrounded prompt was incorrectly approved.');
      testPassed = false;
    } else {
      console.log('[PASS] Ungrounded prompt correctly rejected.');
    }

    // ----------------------------------------------------
    // TEST 2: Cascading Loop Detection (Jaccard)
    // ----------------------------------------------------
    console.log('\n--- Test 2: Local Loop Detection (Jaccard) ---');
    const promptsJaccard = [
      { prompt_text: 'migrate db error pool.query', created_at: new Date() },
      { prompt_text: 'migrate db error pool.query', created_at: new Date() },
      { prompt_text: 'migrate db error pool.query', created_at: new Date() }
    ];
    
    const detection1 = await detectLoop(promptsJaccard, null);
    if (!detection1.isLoop || detection1.methodUsed !== 'jaccard') {
      console.error('[FAIL] Jaccard loop not detected correctly.', detection1);
      testPassed = false;
    } else {
      console.log('[PASS] Jaccard-only loop detected successfully.');
    }

    // ----------------------------------------------------
    // TEST 3: Cascading Loop Detection (Cosine Escalation)
    // ----------------------------------------------------
    console.log('\n--- Test 3: Local Loop Detection (Cosine Escalation) ---');
    // Borderline Jaccard prompts (Jaccard = 0.50)
    const promptsCosine = [
      { prompt_text: 'setup database migrations', created_at: new Date() },
      { prompt_text: 'setup database config', created_at: new Date() },
      { prompt_text: 'setup postgres database', created_at: new Date() }
    ];
    
    // Mock identical embeddings to ensure cosine similarity of 1.0 (>= 0.75)
    mockEmbeddingVector = Array(1536).fill(1.0 / Math.sqrt(1536)); 
    
    const detection2 = await detectLoop(promptsCosine, null);
    if (!detection2.isLoop || detection2.methodUsed !== 'cosine') {
      console.error('[FAIL] Cosine loop not detected correctly.', detection2);
      testPassed = false;
    } else {
      console.log('[PASS] Cosine embeddings escalated loop detected successfully.');
    }

    // ----------------------------------------------------
    // TEST 4: Suppression & Breakout Checks
    // ----------------------------------------------------
    console.log('\n--- Test 4: Continuation vs Breakout Logic ---');
    const lastPromptText = 'execute database query migration';
    const newPromptTextCont = 'execute query db migration'; // Highly similar
    const newPromptTextBreak = 'create user auth routes with jwt'; // Dissimilar
    
    // Continuation
    const check1 = await evaluateContinuationAndBreakout(lastPromptText, newPromptTextCont, null);
    if (check1.status !== 'continuation') {
      console.error('[FAIL] Continuation not detected correctly.', check1);
      testPassed = false;
    } else {
      console.log('[PASS] Continuation check correctly flagged.');
    }

    // Breakout
    const check2 = await evaluateContinuationAndBreakout(lastPromptText, newPromptTextBreak, null);
    if (check2.status !== 'breakout') {
      console.error('[FAIL] Breakout not detected correctly.', check2);
      testPassed = false;
    } else {
      console.log('[PASS] Breakout check correctly flagged.');
    }

    // ----------------------------------------------------
    // TEST 5: State-Graph Update Integration
    // ----------------------------------------------------
    console.log('\n--- Test 5: Incremental State-Graph and Database Writes ---');
    const orgRes = await pool.query(
      "INSERT INTO organizations (name) VALUES ('Loop Verification Org') RETURNING id"
    );
    const orgId = orgRes.rows[0].id;
    const sessionId = 'test-session-state-graph-123';

    // Node 1: Initial decision
    await updateSessionStateGraph(orgId, sessionId, 'Bind middleware to /api', 'done binding');
    
    // Node 2: Superseding decision (triggers cheap rule-based check via "actually")
    await updateSessionStateGraph(orgId, sessionId, 'No wait actually bind middleware to /api/v2 instead', 'done');

    const graphRes = await pool.query(
      "SELECT graph_data FROM session_state_graphs WHERE org_id = $1 AND session_id = $2",
      [orgId, sessionId]
    );
    const graph = graphRes.rows[0].graph_data;
    
    if (graph.nodes.length !== 2) {
      console.error('[FAIL] State-graph does not contain 2 nodes.', graph);
      testPassed = false;
    } else {
      const node1 = graph.nodes[0];
      const node2 = graph.nodes[1];
      if (node1.status !== 'superseded' || node1.replaced_by !== '2' || node2.status !== 'current') {
        console.error('[FAIL] State-graph nodes transition mapping incorrect.', graph);
        testPassed = false;
      } else {
        console.log('[PASS] State-graph timeline transitions (current -> superseded) updated correctly.');
      }
    }

    // Clean up org
    await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);

  } catch (err) {
    console.error('Exception during loop resolution tests:', err.message);
    testPassed = false;
  } finally {
    globalThis.fetch = originalFetch; // Restore original fetch
    await pool.end();
    
    if (testPassed) {
      console.log('\n[SUCCESS] All loop resolution logic and verification checks PASSED!');
      process.exit(0);
    } else {
      console.error('\n[FAILURE] One or more verification checks FAILED.');
      process.exit(1);
    }
  }
}

main();
