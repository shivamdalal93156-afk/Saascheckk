import { calculateLineBasedOverlap } from '../src/services/wasteLedgerService.js';
import { detectLoop } from '../src/services/loopDetector.js';

// Mock DB queries so we do not hit pg database during testing
import { pool } from '../src/config/db.js';
pool.query = async () => ({ rows: [] });

// Intercept OpenAI embeddings API
const originalFetch = globalThis.fetch;
globalThis.fetch = async function (url, options) {
  if (url.includes('api.openai.com/v1/embeddings')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        object: 'list',
        data: [{
          object: 'embedding',
          index: 0,
          embedding: new Array(1536).fill(0.1)
        }]
      })
    };
  }
  return originalFetch(url, options);
};

// Helper from wasteLedgerService to convert JSON/string prompts to unescaped plain texts
function getUnescapedPromptText(promptText) {
  if (!promptText) return '';
  try {
    const messages = typeof promptText === 'string' ? JSON.parse(promptText) : promptText;
    if (Array.isArray(messages)) {
      let fullText = '';
      for (const msg of messages) {
        if (typeof msg.content === 'string') {
          fullText += '\n' + msg.content;
        } else if (Array.isArray(msg.content)) {
          for (const block of msg.content) {
            if (block.type === 'text' && typeof block.text === 'string') {
              fullText += '\n' + block.text;
            }
          }
        }
      }
      return fullText;
    }
  } catch (e) {
    // fallback
  }
  return promptText;
}

function buildPromptWithContext(files, latestCommand, timestamp = null) {
  let systemText = '';
  if (timestamp) {
    systemText += `[Agent Boot] ${timestamp}\n`;
  }
  systemText += `System Instructions: You are Claude Code. Follow guidelines.\n\n`;
  
  files.forEach(f => {
    systemText += `<file path="${f.name}">\n${f.content}\n</file>\n`;
  });

  const messages = [
    { role: 'system', content: systemText },
    { role: 'user', content: latestCommand }
  ];
  return JSON.stringify(messages);
}

async function runTests() {
  console.log('=====================================================================');
  console.log('         REAL-WORLD AUDIT PASS VERIFICATION SUITE');
  console.log('=====================================================================\n');

  // --- PART 1: LINE-BASED OVERLAP MATCHING VS EXACT LCP ---
  console.log('--- TEST 1: Overlap Matching with Prepended Dynamic Headers ---');
  const fileContent = 'const x = 1;\nfunction hello() {\n  console.log("hello world");\n  return true;\n}\n'.repeat(50); // Large file
  
  const p1 = buildPromptWithContext([{ name: 'src/app.js', content: fileContent }], 'list directory', '2026-08-02T12:00:00Z');
  const p2 = buildPromptWithContext([{ name: 'src/app.js', content: fileContent }], 'edit app.js', '2026-08-02T12:00:15Z');

  const p1Clean = getUnescapedPromptText(p1);
  const p2Clean = getUnescapedPromptText(p2);

  // Exact LCP starting from index 0 would fail (LCP = 14 chars due to timestamp difference)
  let exactLcpLen = 0;
  const minLen = Math.min(p1Clean.length, p2Clean.length);
  while (exactLcpLen < minLen && p1Clean[exactLcpLen] === p2Clean[exactLcpLen]) {
    exactLcpLen++;
  }
  
  const overlapRatio = calculateLineBasedOverlap(p1Clean, p2Clean);
  console.log(`- Exact LCP Length: ${exactLcpLen} chars`);
  console.log(`- New Line-based Overlap Ratio: ${(overlapRatio * 100).toFixed(2)}%`);
  console.log(`- Pass Check: ${overlapRatio > 0.90 ? '✓ SUCCESS' : '✗ FAILED'}`);
  console.log();

  console.log('--- TEST 2: Overlap Matching with Reordered Context Files ---');
  const fileA = 'const a = "file A content goes here...";\n'.repeat(30);
  const fileB = 'const b = "file B content goes here...";\n'.repeat(30);

  const pReorder1 = buildPromptWithContext([
    { name: 'fileA.js', content: fileA },
    { name: 'fileB.js', content: fileB }
  ], 'find reference');

  const pReorder2 = buildPromptWithContext([
    { name: 'fileB.js', content: fileB },
    { name: 'fileA.js', content: fileA }
  ], 'find reference');

  const pReorder1Clean = getUnescapedPromptText(pReorder1);
  const pReorder2Clean = getUnescapedPromptText(pReorder2);

  const reorderOverlap = calculateLineBasedOverlap(pReorder1Clean, pReorder2Clean);
  console.log(`- Reordered Context Overlap Ratio: ${(reorderOverlap * 100).toFixed(2)}%`);
  console.log(`- Pass Check: ${reorderOverlap > 0.90 ? '✓ SUCCESS' : '✗ FAILED'}`);
  console.log();


  // --- PART 2: FALSE POSITIVE RESISTANT LOOP DETECTION ---
  console.log('--- TEST 3: Normal Session (Same Code context, Different user inputs) ---');
  const promptsNormal = [
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'create table users') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'add username field') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'write migration sql') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'run migration command') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'verify database tables') }
  ];

  const loopNormal = await detectLoop(promptsNormal, 'org-uuid-1');
  console.log(`- Detected as Loop? ${loopNormal.isLoop}`);
  console.log(`- Consecutive Jaccard Scores:`, loopNormal.jaccardScores);
  console.log(`- Pass Check (Should NOT flag as loop): ${!loopNormal.isLoop ? '✓ SUCCESS' : '✗ FAILED'}`);
  console.log();

  console.log('--- TEST 4: Stuck Session (Same Code context, Repeated user inputs) ---');
  const promptsStuck = [
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'fix syntax error on line 45') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'fix syntax error on line 45') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'fix syntax error on line 45') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'fix syntax error on line 45') },
    { prompt_text: buildPromptWithContext([{ name: 'src/index.js', content: fileContent }], 'fix syntax error on line 45') }
  ];

  const loopStuck = await detectLoop(promptsStuck, 'org-uuid-1');
  console.log(`- Detected as Loop? ${loopStuck.isLoop}`);
  console.log(`- Consecutive Jaccard Scores:`, loopStuck.jaccardScores);
  console.log(`- Pass Check (Should flag as loop): ${loopStuck.isLoop ? '✓ SUCCESS' : '✗ FAILED'}`);
  console.log();
}

runTests();
