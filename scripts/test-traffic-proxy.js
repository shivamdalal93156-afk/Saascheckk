import { randomBytes as randomTestBytes } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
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
      process.env[key] = val;
    }
  }
}

const { Client } = pg;

// 30 realistic coding session prompts
const prompts = [
  // 1. Normal Progressive coding turns (1-5)
  { id: 1, text: "Write a basic Express.js server boilerplate in Javascript." },
  { id: 2, text: "Add a health check endpoint to that Express server that returns JSON status: ok." },
  { id: 3, text: "Now add middleware to parse JSON bodies in requests." },
  { id: 4, text: "How do I configure CORS for this server?" },
  { id: 5, text: "Write a sample unit test for the health check endpoint using Mocha and Chai." },

  // 2. Intentional Loop 1 (6-9)
  { id: 6, text: "Explain what causes this error: TypeError: Cannot read properties of undefined (reading 'split') in Javascript." },
  { id: 7, text: "Explain what causes this error: TypeError: Cannot read properties of undefined (reading 'split') in Javascript." },
  { id: 8, text: "Explain what causes this error: TypeError: Cannot read properties of undefined (reading 'split') in Javascript." },
  { id: 9, text: "TypeError: Cannot read properties of undefined (reading 'split') explain this." },

  // 3. Intentional Loop 2 (10-12)
  { id: 10, text: "Write a function that calculates the factorial of a number recursively in JS." },
  { id: 11, text: "Write a function that calculates the factorial of a number recursively in JS." },
  { id: 12, text: "Factorial calculation function in JS recursive." },

  // 4. Corrections and Retractions (13-17)
  { id: 13, text: "we decided to use Postgres for database_primary" },
  { id: 14, text: "going with MySQL for database instead" }, // Supersession
  { id: 15, text: "We're using Redis for caching." },
  { id: 16, text: "Actually, let's not — it's overkill for now." }, // Retraction
  { id: 17, text: "postgres database final kar diya lekin frontend par custom css chhodo style tag use karenge" }, // Hinglish

  // 5. Large File attachments / File Bloat (18-20)
  { 
    id: 18, 
    text: "Analyze this large code snippet to check for vulnerabilities:\n<file path=\"src/utils/authHelper.js\">\n" + 
          "// Auth helper file containing dummy session keys and logic\n" +
          "const JWT_SECRET = 'super-secret-key-123';\n" +
          "function verifyToken(token) { return token === 'valid'; }\n" +
          "// Placeholder code bloat repetition\n" +
          "console.log('padding code line');\n".repeat(400) +
          "</file>\nWhat does this file do?",
    files: [{ name: "src/utils/authHelper.js" }]
  },
  { 
    id: 19, 
    text: "Analyze this large helper utility file to check for performance bottlenecks:\n<file path=\"src/utils/helperUtil.js\">\n" + 
          "// Utility helper containing performance code\n" +
          "function calculateSum(a, b) { return a + b; }\n" +
          "// Placeholder code bloat repetition\n" +
          "console.log('padding helper line');\n".repeat(400) +
          "</file>\nWhat does this file do?",
    files: [{ name: "src/utils/helperUtil.js" }]
  },
  { id: 20, text: "Write a short comment explaining what the calculateSum function is used for." },

  // 6. Conversational / normal prompts (21-30)
  { id: 21, text: "Great, thank you." },
  { id: 22, text: "What is the weather like in tech terms?" },
  { id: 23, text: "Who is the creator of Javascript?" },
  { id: 24, text: "What is the difference between let and var?" },
  { id: 25, text: "How does the Javascript event loop work?" },
  { id: 26, text: "What are promises in JS?" },
  { id: 27, text: "What is async/await?" },
  { id: 28, text: "Explain the difference between SQL and NoSQL." },
  { id: 29, text: "What is an ORM?" },
  { id: 30, text: "Explain how REST APIs work." }
];

async function runTrafficTest() {
  const dbUrl = process.env.DATABASE_URL;
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;

  if (!apiKey) {
    console.error('❌ Error: SAASCHECK_ANALYSIS_API_KEY is not defined in .env.');
    process.exit(1);
  }

  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  console.log('Connected to PostgreSQL.');

  let orgId = '';
  let developerKey = 'sk-sc-dev-' + randomTestBytes(16).toString('hex');

  try {
    // 1. Database Setup & Clean Up
    console.log('Cleaning up previous E2E validation test entries...');
    const orgRes = await client.query("SELECT id FROM organizations WHERE name = 'E2E Proxy Validation Org'");
    if (orgRes.rows.length > 0) {
      const oldOrgId = orgRes.rows[0].id;
      await client.query("DELETE FROM waste_ledger WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM loop_resolutions WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM prompt_logs WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM developer_keys WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM proxy_routes WHERE org_id = $1", [oldOrgId]);
      await client.query("DELETE FROM organizations WHERE id = $1", [oldOrgId]);
      console.log('Old E2E data cleared.');
    }

    console.log('Inserting test organization...');
    const insertOrg = await client.query("INSERT INTO organizations (name) VALUES ('E2E Proxy Validation Org') RETURNING id");
    orgId = insertOrg.rows[0].id;

    console.log('Inserting proxy route...');
    const encryptedKey = encrypt(apiKey);
    const insertRoute = await client.query(
      `INSERT INTO proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode) 
       VALUES ($1, 'Gemini OpenAI Proxy Route', 'https://generativelanguage.googleapis.com/v1beta/openai/', $2, 'openai-compatible') 
       RETURNING id`,
      [orgId, encryptedKey]
    );
    const routeId = insertRoute.rows[0].id;

    console.log('Inserting developer key...');
    await client.query(
      "INSERT INTO developer_keys (org_id, key_label, api_key, proxy_route_id) VALUES ($1, 'E2E Developer Key', $2, $3)",
      [orgId, developerKey, routeId]
    );
    console.log('Database configured successfully.');

    // 2. Route Requests Through Proxy
    console.log(`\nStarting sequential proxy traffic simulation (30 prompts with 4s delay, model: gemini-3.5-flash)...`);
    const totalRequests = prompts.length;
    let successCount = 0;
    let totalCost = 0;

    for (const prompt of prompts) {
      console.log(`[Prompt ${prompt.id}/${totalRequests}] Sending: "${prompt.text.slice(0, 60).replace(/\n/g, ' ')}..."`);
      
      const payload = {
        model: 'gemini-3.5-flash',
        messages: [{ role: 'user', content: prompt.text }]
      };
      if (prompt.files) {
        payload.files = prompt.files;
      }

      try {
        const response = await fetch('http://127.0.0.1:5000/api/proxy/openai-compatible/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${developerKey}`,
            'Content-Type': 'application/json',
            'X-Project-Name': 'E2E-Proxy-Validation-Project'
          },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          console.error(`❌ Prompt ${prompt.id} failed with status ${response.status}: ${await response.text()}`);
        } else {
          const data = await response.json();
          successCount++;
          console.log(`   Reply (${successCount}): "${data.choices?.[0]?.message?.content?.trim().slice(0, 75).replace(/\n/g, ' ')}..."`);
        }
      } catch (err) {
        console.error(`❌ Prompt ${prompt.id} request error:`, err.message);
      }

      // 4000ms delay to prevent rate-limiting by free tier model
      await new Promise(resolve => setTimeout(resolve, 4000));
    }

    console.log(`\nSimulation finished. ${successCount}/${totalRequests} requests completed successfully.`);

    // 3. Trigger Waste Ledger Recomputation
    console.log('\nRunning Waste Ledger recomputation...');
    const wasteResult = await processWasteLedgerBatch();
    console.log(`Waste ledger recomputed. Recomputed sessions count:`, wasteResult.processedSessions);

    // 4. Trigger Context Memory Extraction
    console.log('\nRunning Context-Memory extraction from logged prompts...');
    const logsRes = await client.query(
      `SELECT id, prompt_text 
       FROM prompt_logs 
       WHERE org_id = $1 
       ORDER BY created_at ASC`,
      [orgId]
    );

    console.log(`Found ${logsRes.rows.length} logged prompts to process.`);
    for (const log of logsRes.rows) {
      const messages = JSON.parse(log.prompt_text);
      const userText = messages[messages.length - 1].content;
      console.log(`- Extracting: "${userText.slice(0, 50).replace(/\n/g, ' ')}..."`);
      await processMessage(userText, log.id, 'user');
    }

    // 5. Gather & Print Final Results
    console.log('\n=====================================================================');
    console.log('                     E2E REAL TRAFFIC REPORT');
    console.log('=====================================================================');

    // Cost details
    const costRes = await client.query("SELECT SUM(cost_usd) as total_cost FROM prompt_logs WHERE org_id = $1", [orgId]);
    console.log(`1. Total Requests Sent:   ${successCount}`);
    console.log(`   Total Cost Incurred:   $${parseFloat(costRes.rows[0].total_cost || 0).toFixed(6)}`);

    // Waste ledger row
    const ledgerRes = await client.query("SELECT * FROM waste_ledger WHERE org_id = $1", [orgId]);
    if (ledgerRes.rows.length > 0) {
      const row = ledgerRes.rows[0];
      console.log('\n2. Waste-Ledger Outputs (Raw $ and Tokens):');
      console.log(`   - Loop Waste:          $${parseFloat(row.loop_waste_usd).toFixed(6)} (${row.loop_waste_tokens} tokens)`);
      console.log(`   - Missed Cache:        $${parseFloat(row.missed_cache_savings_usd).toFixed(6)} (${row.missed_cache_savings_tokens} tokens)`);
      console.log(`   - Discarded Output:    $${parseFloat(row.discarded_output_usd).toFixed(6)} (${row.discarded_output_tokens} tokens)`);
      console.log(`   - Unused File Bloat:   $${parseFloat(row.unused_file_bloat_usd).toFixed(6)} (${row.unused_file_bloat_tokens} tokens)`);
      console.log(`   - Structural Overhead: $${parseFloat(row.structural_overhead_usd).toFixed(6)} (${row.structural_overhead_tokens} tokens)`);
      console.log(`   - Potential Opt (LLM): $${parseFloat(row.potential_optimization_usd).toFixed(6)} (${row.potential_optimization_tokens} tokens)`);
    } else {
      console.log('\n❌ Error: No waste ledger row found in DB for org.');
    }

    // Loop resolutions
    const loopsRes = await client.query("SELECT id, status, loop_details FROM loop_resolutions WHERE org_id = $1", [orgId]);
    console.log(`\n3. Loop Detection Results: Found ${loopsRes.rows.length} loops.`);
    for (const loop of loopsRes.rows) {
      console.log(`   - Loop ID: ${loop.id}, Status: ${loop.status}`);
      console.log(`     Flagged prompt IDs:`, loop.loop_details?.prompt_ids);
    }

    // Context memory state
    const facts = loadFacts();
    console.log(`\n4. Context-Memory State (Explicit and Historical facts):`);
    facts.forEach(f => {
      console.log(`   - Entity: "${f.entity}", Attr: "${f.attribute}", Value: "${f.value}", Status: "${f.status}"`);
    });

  } catch (err) {
    console.error('Execution failure during traffic test:', err.message, err.stack);
  } finally {
    await client.end();
  }
}

runTrafficTest();
