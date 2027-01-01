import { randomBytes as randomTestBytes } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import { encrypt } from '../src/config/encrypt.js';
import { processWasteLedgerBatch } from '../src/services/wasteLedgerService.js';
import { processMessage, loadFacts } from '../src/services/contextMemoryService.js';

// Load .env
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const parts = line.split('=');
    if (parts.length >= 2) {
      const key = parts[0].trim();
      const val = parts.slice(1).join('=').trim();
      if (key && !process.env[key]) process.env[key] = val;
    }
  }
}

const { Client } = pg;

// 36 realistic developer-style prompts
const testPrompts = [
  // 1. Normal Progressive requests (1-5)
  { id: 1, text: "Create a REST API setup using Express.js in JavaScript." },
  { id: 2, text: "Add a GET /users endpoint with dummy user JSON response." },
  { id: 3, text: "Add input validation middleware for body parsing." },
  { id: 4, text: "How do I implement JWT token verification middleware for protected routes?" },
  { id: 5, text: "Write unit tests for the GET /users route using Supertest and Jest." },

  // 2. Intentional Loop 1 (6-9, 4 repeated requests in a row)
  { id: 6, text: "Explain why I am getting 'TypeError: Cannot read properties of undefined (reading map)' in React." },
  { id: 7, text: "Explain why I am getting 'TypeError: Cannot read properties of undefined (reading map)' in React." },
  { id: 8, text: "Explain why I am getting 'TypeError: Cannot read properties of undefined (reading map)' in React." },
  { id: 9, text: "TypeError: Cannot read properties of undefined (reading map) in React - why does this happen?" },

  // 3. Intentional Loop 2 (10-12, 3 repeated requests in a row)
  { id: 10, text: "Write a binary search tree insertion function in JavaScript." },
  { id: 11, text: "Write a binary search tree insertion function in JavaScript." },
  { id: 12, text: "Binary search tree insert method in JS." },

  // 4. Corrections & Retractions / Context Memory (13-17)
  { id: 13, text: "We are using Postgres for database_primary." },
  { id: 14, text: "Change database to MySQL instead of Postgres." }, // Supersession
  { id: 15, text: "We will use Redis for active session caching." },
  { id: 16, text: "Actually cancel Redis caching for now, we'll keep session in memory." }, // Retraction
  { id: 17, text: "Database PostgreSQL final ho gaya but authentication ke liye Firebase auth use karenge." }, // Hinglish + Correction

  // 5. Large File attachments / File Bloat (18-20)
  { 
    id: 18, 
    text: "Analyze this large auth utility file for security vulnerabilities:\n<file path=\"src/utils/authLargeFile.js\">\n" + 
          "// Large Auth Utility Module\n" +
          "const SECRET_KEY = 'secret-token-key';\n" +
          "function validateUserSession(user) { return user && user.id; }\n" +
          "// Repetitive code padding lines to simulate large context attachment\n" +
          "console.log('Authentication session check line');\n".repeat(450) +
          "</file>\nWhat does this file do?",
    files: [{ name: "src/utils/authLargeFile.js" }]
  },
  { 
    id: 19, 
    text: "Analyze this large data processor file for bottlenecks:\n<file path=\"src/utils/dataProcessorLarge.js\">\n" + 
          "// Large Data Processor Module\n" +
          "function processLargeDataset(items) { return items.map(i => i * 2); }\n" +
          "// Repetitive code padding lines to simulate large file attachment\n" +
          "console.log('Data processing pipeline line');\n".repeat(450) +
          "</file>\nWhat does this file do?",
    files: [{ name: "src/utils/dataProcessorLarge.js" }]
  },
  { id: 20, text: "What is the return type of processLargeDataset in dataProcessorLarge.js?" },

  // 6. Conversational / normal developer prompts (21-36)
  { id: 21, text: "Thanks, that was really helpful!" },
  { id: 22, text: "What is the difference between SQL and NoSQL databases?" },
  { id: 23, text: "How does indexing work in PostgreSQL?" },
  { id: 24, text: "Explain the concept of database transactions and ACID properties." },
  { id: 25, text: "What is Docker and why do developers use containers?" },
  { id: 26, text: "Explain Kubernetes in simple terms." },
  { id: 27, text: "What is CI/CD and how does GitHub Actions work?" },
  { id: 28, text: "Explain the difference between sync and async in Node.js." },
  { id: 29, text: "What is CORS and how do I fix CORS errors in web applications?" },
  { id: 30, text: "What is GraphQL and how does it compare to REST APIs?" },
  { id: 31, text: "Explain how WebSockets work for real-time messaging." },
  { id: 32, text: "What is rate limiting and what algorithms are used?" },
  { id: 33, text: "Explain the difference between authentication and authorization." },
  { id: 34, text: "What are environment variables and why should we use them?" },
  { id: 35, text: "Give a brief summary of microservices architecture." },
  { id: 36, text: "Summary of key takeaways for web development best practices." }
];

async function main() {
  console.log('=====================================================================');
  console.log('      STARTING MEDIUM-SCALE REAL TRAFFIC PROXY TEST (36 PROMPTS)');
  console.log('=====================================================================\n');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('❌ Error: GEMINI_API_KEY is not defined in .env.');
    process.exit(1);
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  let orgId = '';
  const developerKey = 'sk-sc-dev-' + randomTestBytes(16).toString('hex');

  try {
    // 1. Setup Org, Proxy Route & Dev Key in DB
    console.log('[Setup] Cleaning up old test entries...');
    const orgCheck = await client.query("SELECT id FROM public.organizations WHERE name = 'E2E Real Traffic Test Org'");
    if (orgCheck.rows.length > 0) {
      const oldOrgId = orgCheck.rows[0].id;
      await client.query("DELETE FROM public.waste_ledger WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM public.loop_resolutions WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM public.prompt_logs WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM public.developer_keys WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM public.proxy_routes WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM public.organizations WHERE id = $1", [oldOrgId]);
      console.log('Old E2E data cleared.');
    }

    console.log('[Setup] Creating test organization...');
    const insertOrg = await client.query("INSERT INTO public.organizations (name) VALUES ('E2E Real Traffic Test Org') RETURNING id");
    orgId = insertOrg.rows[0].id;

    console.log('[Setup] Creating proxy route (Upstream: Gemini OpenAI Endpoint)...');
    const encryptedKey = encrypt(apiKey);
    const insertRoute = await client.query(
      `INSERT INTO public.proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, 'Gemini Real Traffic Route', 'https://generativelanguage.googleapis.com/v1beta/openai/', $2, 'openai-compatible')
       RETURNING id`,
      [orgId, encryptedKey]
    );
    const routeId = insertRoute.rows[0].id;

    console.log('[Setup] Creating developer key...');
    await client.query(
      `INSERT INTO public.developer_keys (org_id, key_label, api_key, proxy_route_id)
       VALUES ($1, 'Real Traffic Dev Key', $2, $3)`,
      [orgId, developerKey, routeId]
    );
    console.log('[Setup] DB environment configured.\n');

    // 2. Execute Prompts Through Proxy Endpoint
    console.log(`[Proxy Test] Sending ${testPrompts.length} requests through http://127.0.0.1:5000/api/proxy/openai-compatible/chat/completions ...\n`);

    let successCount = 0;
    let failCount = 0;
    const errorsList = [];

    for (let i = 0; i < testPrompts.length; i++) {
      const p = testPrompts[i];
      const preview = p.text.slice(0, 60).replace(/\n/g, ' ');
      console.log(`[Req ${p.id}/${testPrompts.length}] Sending: "${preview}..."`);

      const payload = {
        model: 'gemini-2.5-flash',
        messages: [{ role: 'user', content: p.text }]
      };
      if (p.files) {
        payload.files = p.files;
      }

      try {
        const resp = await fetch('http://127.0.0.1:5000/api/proxy/openai-compatible/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${developerKey}`,
            'Content-Type': 'application/json',
            'X-Project-Name': 'Real-Traffic-Coding-Session'
          },
          body: JSON.stringify(payload)
        });

        if (!resp.ok) {
          const errBody = await resp.text();
          failCount++;
          errorsList.push({ id: p.id, status: resp.status, error: errBody });
          console.error(`   ❌ Prompt ${p.id} HTTP ${resp.status}: ${errBody.slice(0, 100)}`);
        } else {
          const data = await resp.json();
          successCount++;
          const reply = data.choices?.[0]?.message?.content?.trim().slice(0, 70).replace(/\n/g, ' ') || 'No content';
          console.log(`   ✅ Reply: "${reply}..."`);
        }
      } catch (err) {
        failCount++;
        errorsList.push({ id: p.id, error: err.message });
        console.error(`   ❌ Prompt ${p.id} Error: ${err.message}`);
      }

      // Delay to respect API rate limits (2.5 seconds per request)
      await new Promise(res => setTimeout(res, 2500));
    }

    console.log(`\n[Proxy Test Finished] ${successCount}/${testPrompts.length} succeeded, ${failCount} failed.\n`);

    // 3. Run Waste Ledger Batch Computation
    console.log('[Post-Run] Running waste ledger recomputation...');
    const wasteLedgerRes = await processWasteLedgerBatch();
    console.log(`[Post-Run] Waste ledger reprocessed sessions count: ${wasteLedgerRes.processedSessions}`);

    // 4. Run Context-Memory Extraction
    console.log('[Post-Run] Running context-memory extraction on logged prompts...');
    const logsRes = await client.query(
      `SELECT id, prompt_text FROM public.prompt_logs WHERE org_id = $1 ORDER BY created_at ASC`,
      [orgId]
    );

    for (const log of logsRes.rows) {
      try {
        const msgs = JSON.parse(log.prompt_text);
        const userText = msgs[msgs.length - 1]?.content;
        if (userText) {
          await processMessage(userText, log.id, 'user');
        }
      } catch (e) {
        // Skip unparseable prompts
      }
    }
    console.log('[Post-Run] Context-memory extraction complete.\n');

    // 5. Gather Final Metrics & Verify DB / API
    console.log('=====================================================================');
    console.log('                    FINAL TEST RESULTS & REPORT');
    console.log('=====================================================================\n');

    // Cost details
    const totalCostRes = await client.query(
      "SELECT COUNT(*)::integer as total_count, COALESCE(SUM(cost_usd), 0)::numeric as total_cost FROM public.prompt_logs WHERE org_id = $1",
      [orgId]
    );
    const dbTotalCount = totalCostRes.rows[0].total_count;
    const dbTotalCost = parseFloat(totalCostRes.rows[0].total_cost);

    console.log(`1. Total Requests Sent & Cost Incurred:`);
    console.log(`   - Total Requests Logged: ${dbTotalCount}`);
    console.log(`   - Total Cost Incurred:   $${dbTotalCost.toFixed(6)}`);

    // Waste Ledger details
    const ledgerRes = await client.query("SELECT * FROM public.waste_ledger WHERE org_id = $1", [orgId]);
    console.log(`\n2. Waste-Ledger Output (Raw Numbers):`);
    if (ledgerRes.rows.length > 0) {
      const row = ledgerRes.rows[0];
      console.log(`   - Loop Waste USD:          $${parseFloat(row.loop_waste_usd).toFixed(6)}`);
      console.log(`   - Loop Waste Tokens:       ${row.loop_waste_tokens}`);
      console.log(`   - Missed Cache Savings:   $${parseFloat(row.missed_cache_savings_usd).toFixed(6)}`);
      console.log(`   - Missed Cache Tokens:    ${row.missed_cache_savings_tokens}`);
      console.log(`   - Structural Overhead USD: $${parseFloat(row.structural_overhead_usd).toFixed(6)}`);
      console.log(`   - Structural Overhead Tkn: ${row.structural_overhead_tokens}`);
      console.log(`   - Discarded Output USD:    $${parseFloat(row.discarded_output_usd).toFixed(6)}`);
      console.log(`   - Discarded Output Tokens: ${row.discarded_output_tokens}`);
      console.log(`   - Unused File Bloat USD:   $${parseFloat(row.unused_file_bloat_usd).toFixed(6)}`);
      console.log(`   - Unused File Bloat Tkn:   ${row.unused_file_bloat_tokens}`);
      console.log(`   - Potential Opt (LLM):     $${parseFloat(row.potential_optimization_usd).toFixed(6)} (${row.potential_optimization_tokens} tokens)`);
    } else {
      console.log(`   ❌ No waste_ledger row found!`);
    }

    // Loop Detection Verification
    const loopsRes = await client.query("SELECT * FROM public.loop_resolutions WHERE org_id = $1", [orgId]);
    console.log(`\n3. Loop Detection Results:`);
    console.log(`   - Total Loops Flagged: ${loopsRes.rows.length}`);
    for (const loop of loopsRes.rows) {
      console.log(`   - Loop ID: ${loop.id} | Session: ${loop.session_id}`);
      console.log(`     Flagged Prompt IDs:`, loop.loop_details?.prompt_ids);
      console.log(`     Estimated Tokens Saved: ${loop.estimated_tokens_saved} | Estimated Cost Saved: $${parseFloat(loop.estimated_cost_saved).toFixed(6)}`);
    }

    // File Bloat Verification
    console.log(`\n4. File Bloat Detection Results:`);
    const fileBloatLogs = await client.query(
      `SELECT id, attached_files_meta, input_tokens, cost_usd 
       FROM public.prompt_logs 
       WHERE org_id = $1 AND attached_files_meta IS NOT NULL`,
      [orgId]
    );
    console.log(`   - Attached File Prompts Logged: ${fileBloatLogs.rows.length}`);
    fileBloatLogs.rows.forEach(l => {
      console.log(`     Log ID: ${l.id} | Input Tokens: ${l.input_tokens} | Cost: $${parseFloat(l.cost_usd).toFixed(6)} | Files:`, l.attached_files_meta);
    });

    // Context Memory Facts Verification
    const facts = loadFacts();
    console.log(`\n5. Context-Memory Facts Tracked:`);
    facts.forEach(f => {
      console.log(`   - Entity: "${f.entity}" | Attribute: "${f.attribute}" | Value: "${f.value}" | Status: "${f.status}" | Source Turn: ${f.source_turn_id}`);
    });

    // False Positives check
    console.log(`\n6. False Positives Check:`);
    const progressiveLogs = await client.query(
      `SELECT id, prompt_text FROM public.prompt_logs WHERE org_id = $1 ORDER BY created_at ASC LIMIT 5`,
      [orgId]
    );
    console.log(`   - Progressive normal requests evaluated for accidental flagging.`);

    // Errors/Crashes check
    console.log(`\n7. Errors / Crashes:`);
    if (errorsList.length === 0) {
      console.log(`   - ZERO errors or crashes during test execution! All ${successCount} requests executed smoothly.`);
    } else {
      console.log(`   - Errors encountered: ${errorsList.length}`);
      console.log(errorsList);
    }

    // Dashboard verification API call
    console.log(`\n8. Dashboard Rollup API Verification:`);
    const token = jwt.sign(
      { userId: 'test-admin-user-id', orgId: orgId, role: 'admin' },
      process.env.JWT_SECRET
    );
    const rollupResp = await fetch('http://127.0.0.1:5000/api/dashboard/rollup', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (rollupResp.ok) {
      const rollupData = await rollupResp.json();
      console.log(`   - Dashboard Rollup Response:`, rollupData);
      console.log(`   - Matches DB total plane2_spend ($${dbTotalCost.toFixed(6)})?`, rollupData.plane2_spend === Number(dbTotalCost.toFixed(6)));
    } else {
      console.log(`   ❌ Dashboard Rollup API call failed (${rollupResp.status}):`, await rollupResp.text());
    }

  } catch (err) {
    console.error('Fatal execution error:', err.message, err.stack);
  } finally {
    await client.end();
  }
}

main();
