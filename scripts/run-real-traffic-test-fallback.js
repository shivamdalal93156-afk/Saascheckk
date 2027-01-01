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
  console.log('  STARTING FULL 36-PROMPT REAL TRAFFIC TEST WITH MULTI-PROVIDER FALLBACK');
  console.log('=====================================================================\n');

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  let orgId = '';

  // Provider configurations for fallback chain
  const providerConfigs = [
    {
      name: 'Gemini (Primary)',
      key: process.env.GEMINI_API_KEY,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: 'gemini-2.5-flash',
      devKey: 'sk-sc-dev-' + randomTestBytes(16).toString('hex')
    },
    {
      name: 'ZenMux Key 1 (Fallback 1)',
      key: process.env.ZENMUX_KEY_1,
      baseUrl: 'https://zenmux.ai/api/v1/',
      model: 'z-ai/glm-4.7-flash-free',
      devKey: 'sk-sc-dev-' + randomTestBytes(16).toString('hex')
    },
    {
      name: 'ZenMux Key 2 (Fallback 2)',
      key: process.env.ZENMUX_KEY_2,
      baseUrl: 'https://zenmux.ai/api/v1/',
      model: 'z-ai/glm-4.7-flash-free',
      devKey: 'sk-sc-dev-' + randomTestBytes(16).toString('hex')
    },
    {
      name: 'ZenMux Key 3 (Fallback 3)',
      key: process.env.ZENMUX_KEY_3,
      baseUrl: 'https://zenmux.ai/api/v1/',
      model: 'z-ai/glm-4.7-flash-free',
      devKey: 'sk-sc-dev-' + randomTestBytes(16).toString('hex')
    },
    {
      name: 'OpenRouter Key 4 (Fallback 4)',
      key: process.env.OPENROUTER_KEY_4,
      baseUrl: 'https://openrouter.ai/api/v1/',
      model: 'openrouter/auto',
      devKey: 'sk-sc-dev-' + randomTestBytes(16).toString('hex')
    }
  ];

  try {
    // 1. Setup Org, Proxy Routes & Dev Keys in DB
    console.log('[Setup] Cleaning up old test entries...');
    const orgCheck = await client.query("SELECT id FROM public.organizations WHERE name = 'E2E Real Traffic Fallback Org'");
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
    const insertOrg = await client.query("INSERT INTO public.organizations (name) VALUES ('E2E Real Traffic Fallback Org') RETURNING id");
    orgId = insertOrg.rows[0].id;

    console.log('[Setup] Provisioning proxy routes & developer keys for fallback chain...');
    for (const p of providerConfigs) {
      const encryptedKey = encrypt(p.key);
      const insertRoute = await client.query(
        `INSERT INTO public.proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
         VALUES ($1, $2, $3, $4, 'openai-compatible')
         RETURNING id`,
        [orgId, p.name, p.baseUrl, encryptedKey]
      );
      p.routeId = insertRoute.rows[0].id;

      await client.query(
        `INSERT INTO public.developer_keys (org_id, key_label, api_key, proxy_route_id)
         VALUES ($1, $2, $3, $4)`,
        [orgId, p.name + ' Dev Key', p.devKey, p.routeId]
      );
    }
    console.log('[Setup] All 5 proxy routes & developer keys configured.\n');

    // 2. Execute Prompts Through Proxy Endpoint with Fallback Chain
    console.log(`[Proxy Test] Sending ${testPrompts.length} requests through proxy with automatic fallback...\n`);

    const requestResults = [];
    const providerStats = {};

    for (let i = 0; i < testPrompts.length; i++) {
      const p = testPrompts[i];
      const preview = p.text.slice(0, 60).replace(/\n/g, ' ');
      console.log(`[Req ${p.id}/${testPrompts.length}] Sending: "${preview}..."`);

      let servedBy = null;
      let finalResponseData = null;
      let lastError = null;

      // Try each provider in chain
      for (const prov of providerConfigs) {
        const payload = {
          model: prov.model,
          messages: [{ role: 'user', content: p.text }]
        };
        if (p.files) {
          payload.files = p.files;
        }

        try {
          const resp = await fetch('http://127.0.0.1:5000/api/proxy/openai-compatible/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${prov.devKey}`,
              'Content-Type': 'application/json',
              'X-Project-Name': 'Real-Traffic-Fallback-Session'
            },
            body: JSON.stringify(payload)
          });

          if (resp.ok) {
            const data = await resp.json();
            servedBy = prov.name;
            finalResponseData = data;
            providerStats[prov.name] = (providerStats[prov.name] || 0) + 1;
            const reply = data.choices?.[0]?.message?.content?.trim().slice(0, 70).replace(/\n/g, ' ') || 'No content';
            console.log(`   ✅ Serviced by [${prov.name}] -> Reply: "${reply}..."`);
            break; // Success! Exit fallback chain for this prompt
          } else {
            const errText = await resp.text();
            lastError = `Status ${resp.status}: ${errText.slice(0, 100)}`;
            console.log(`   ⚠️ Provider [${prov.name}] failed (${resp.status}) -> Trying fallback...`);
          }
        } catch (err) {
          lastError = err.message;
          console.log(`   ⚠️ Provider [${prov.name}] error (${err.message}) -> Trying fallback...`);
        }

        // Brief 500ms delay before attempting next fallback provider
        await new Promise(res => setTimeout(res, 500));
      }

      if (!servedBy) {
        console.error(`   ❌ Prompt ${p.id} FAILED on ALL fallback providers! Last error: ${lastError}`);
        requestResults.push({ id: p.id, success: false, error: lastError });
      } else {
        requestResults.push({ id: p.id, success: true, servedBy });
      }

      // 2-second delay between prompt turns
      await new Promise(res => setTimeout(res, 2000));
    }

    const successTotal = requestResults.filter(r => r.success).length;
    console.log(`\n[Proxy Traffic Finished] ${successTotal}/${testPrompts.length} requests completed successfully.\n`);
    console.log('[Provider Breakdown]:', providerStats);

    // 3. Run Waste Ledger Batch Computation
    console.log('\n[Post-Run] Running waste ledger recomputation...');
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
        // Skip unparseable
      }
    }
    console.log('[Post-Run] Context-memory extraction complete.\n');

    // 5. Gather Final Metrics & Verify DB / API
    console.log('=====================================================================');
    console.log('               FALLBACK RUN FINAL REPORT & DB METRICS');
    console.log('=====================================================================\n');

    // Cost details
    const totalCostRes = await client.query(
      "SELECT COUNT(*)::integer as total_count, COALESCE(SUM(cost_usd), 0)::numeric as total_cost FROM public.prompt_logs WHERE org_id = $1",
      [orgId]
    );
    const dbTotalCount = totalCostRes.rows[0].total_count;
    const dbTotalCost = parseFloat(totalCostRes.rows[0].total_cost);

    console.log(`1. Total Requests Logged: ${dbTotalCount}`);
    console.log(`   Total Cost Incurred:   $${dbTotalCost.toFixed(6)}`);

    // Provider usage breakdown
    console.log(`\nProvider Distribution:`);
    for (const [pName, count] of Object.entries(providerStats)) {
      console.log(`   - ${pName}: ${count} requests`);
    }

    // Waste Ledger details
    const ledgerRes = await client.query("SELECT * FROM public.waste_ledger WHERE org_id = $1", [orgId]);
    console.log(`\n2. Waste-Ledger Output (Raw Numbers):`);
    if (ledgerRes.rows.length > 0) {
      const row = ledgerRes.rows[0];
      console.log(`   - Loop Waste USD:          $${parseFloat(row.loop_waste_usd).toFixed(6)} (${row.loop_waste_tokens} tokens)`);
      console.log(`   - Missed Cache Savings:   $${parseFloat(row.missed_cache_savings_usd).toFixed(6)} (${row.missed_cache_savings_tokens} tokens)`);
      console.log(`   - Structural Overhead USD: $${parseFloat(row.structural_overhead_usd).toFixed(6)} (${row.structural_overhead_tokens} tokens)`);
      console.log(`   - Discarded Output USD:    $${parseFloat(row.discarded_output_usd).toFixed(6)} (${row.discarded_output_tokens} tokens)`);
      console.log(`   - Unused File Bloat USD:   $${parseFloat(row.unused_file_bloat_usd).toFixed(6)} (${row.unused_file_bloat_tokens} tokens)`);
      console.log(`   - Potential Opt (LLM):     $${parseFloat(row.potential_optimization_usd).toFixed(6)} (${row.potential_optimization_tokens} tokens)`);
    }

    // Loop Detection Verification
    const loopsRes = await client.query("SELECT * FROM public.loop_resolutions WHERE org_id = $1", [orgId]);
    console.log(`\n3. Loop Detection Results: Found ${loopsRes.rows.length} loops`);
    for (const loop of loopsRes.rows) {
      console.log(`   - Loop ID: ${loop.id} | Session: ${loop.session_id}`);
      console.log(`     Flagged Prompt IDs:`, loop.loop_details?.prompt_ids);
      console.log(`     Saved Tokens: ${loop.estimated_tokens_saved} | Saved Cost: $${parseFloat(loop.estimated_cost_saved).toFixed(6)}`);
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

    // Dashboard verification API call
    console.log(`\n5. Dashboard Rollup API Verification:`);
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
      console.log(`   - plane2_spend ($${rollupData.plane2_spend}) matches DB SUM(cost_usd) ($${dbTotalCost.toFixed(6)})?`, rollupData.plane2_spend === Number(dbTotalCost.toFixed(6)));
    }

  } catch (err) {
    console.error('Fatal execution error:', err.message, err.stack);
  } finally {
    await client.end();
  }
}

main();
