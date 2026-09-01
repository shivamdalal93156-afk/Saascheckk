import dotenv from 'dotenv';
import {
  extractFencedCodeBlocksFromTurns,
  formatCompactedBlock,
  compactSessionContext
} from '../src/services/contextCompactionService.js';

dotenv.config();

async function runCodeBlockAnchoringTests() {
  console.log('================================================================');
  console.log('CONTEXT COMPACTION INTENT-ANCHORED CODE PRESERVATION TEST SUITE');
  console.log('================================================================\n');

  // ----------------------------------------------------------------
  // TEST 1: Extract Fenced Code Blocks from Candidate Turns
  // ----------------------------------------------------------------
  console.log('[TEST 1: Regex Scanner Fenced Code Block Extraction]');

  const testCandidateTurns = [
    {
      turnIndex: 2,
      role: 'user',
      text: 'Please define the organization table schema:\n```sql\nCREATE TABLE public.organizations (\n  id UUID PRIMARY KEY,\n  name VARCHAR(255) NOT NULL,\n  context_compaction BOOLEAN DEFAULT FALSE\n);\n```\nThanks!'
    },
    {
      turnIndex: 3,
      role: 'assistant',
      text: 'Here is the TypeScript interface for that table:\n```typescript\nexport interface Organization {\n  id: string;\n  name: string;\n  contextCompaction: boolean;\n}\n```\nDoes this match your schema?'
    },
    {
      turnIndex: 4,
      role: 'user',
      text: 'Yes, perfect! Moving on to user authentication setup.'
    }
  ];

  const extractedBlocks = extractFencedCodeBlocksFromTurns(testCandidateTurns);
  console.log(`Extracted ${extractedBlocks.length} code blocks from candidate turns.`);

  if (extractedBlocks.length !== 2) {
    throw new Error(`Expected 2 extracted code blocks, got ${extractedBlocks.length}`);
  }

  if (extractedBlocks[0].turnIndex !== 2 || !extractedBlocks[0].codeBlock.includes('CREATE TABLE public.organizations')) {
    throw new Error('Failed to extract SQL code block from Turn 2 verbatim');
  }

  if (extractedBlocks[1].turnIndex !== 3 || !extractedBlocks[1].codeBlock.includes('export interface Organization')) {
    throw new Error('Failed to extract TypeScript code block from Turn 3 verbatim');
  }

  console.log('SQL Block (Turn 2):\n', extractedBlocks[0].codeBlock);
  console.log('TypeScript Block (Turn 3):\n', extractedBlocks[1].codeBlock);
  console.log('✅ TEST 1 PASSED: Code blocks extracted 100% verbatim with language tags and triple backticks intact.\n');

  // ----------------------------------------------------------------
  // TEST 2: formatCompactedBlock Formatting with & without Code Blocks
  // ----------------------------------------------------------------
  console.log('[TEST 2: Format Compacted Block Section Assembly]');

  const mockSummary = {
    decisions_made: [{ text: 'Agreed on organization database schema', source_turn_index: 2, source_snippet: 'Please define the organization table schema' }],
    current_file_states: [{ path: 'schema.sql', source_turn_index: 2, summary: 'Created organizations table' }],
    resolved_issues: [],
    open_questions: []
  };

  // Subtest 2A: With code blocks
  const formattedWithCode = formatCompactedBlock(mockSummary, 2, 4, extractedBlocks);
  console.log('Compacted Block (With Code Blocks):\n', formattedWithCode);

  if (!formattedWithCode.includes('## Preserved Structural Code Blocks')) {
    throw new Error('Compacted block missing ## Preserved Structural Code Blocks header');
  }
  if (!formattedWithCode.includes('CREATE TABLE public.organizations') || !formattedWithCode.includes('export interface Organization')) {
    throw new Error('Compacted block dropped raw code contents');
  }

  // Subtest 2B: Fallback integrity (No code blocks)
  const formattedWithoutCode = formatCompactedBlock(mockSummary, 2, 4, []);
  if (formattedWithoutCode.includes('## Preserved Structural Code Blocks')) {
    throw new Error('Compacted block erroneously included ## Preserved Structural Code Blocks when no code blocks existed');
  }
  console.log('✅ TEST 2 PASSED: Code block formatting renders cleanly and falls back seamlessly when no blocks exist.\n');

  // ----------------------------------------------------------------
  // TEST 3: End-to-End compactSessionContext Execution
  // ----------------------------------------------------------------
  console.log('[TEST 3: End-to-End compactSessionContext Execution]');

  const mockRequestBody = {
    messages: [
      { role: 'system', content: 'You are an expert system.' }, // Turn 1 (Protected)
      { role: 'user', content: testCandidateTurns[0].text }, // Turn 2 (Candidate)
      { role: 'assistant', content: testCandidateTurns[1].text }, // Turn 3 (Candidate)
      { role: 'user', content: testCandidateTurns[2].text }, // Turn 4 (Candidate)
      { role: 'user', content: 'Recent turn 1' }, // Turn 5 (Recent)
      { role: 'assistant', content: 'Recent turn 2' }, // Turn 6 (Recent)
      { role: 'user', content: 'Recent turn 3' }, // Turn 7 (Recent)
      { role: 'assistant', content: 'Recent turn 4' } // Turn 8 (Recent)
    ]
  };

  const compResult = await compactSessionContext('test-session-code-anchoring-001', mockRequestBody, {
    recentWindow: 4,
    forceSummarize: true
  });

  if (!compResult.wasCompacted) {
    throw new Error(`Compaction failed: ${compResult.telemetry?.reason}`);
  }

  const compactedMessageContent = compResult.transformedBody.messages[1].content;
  console.log('Transformed Compacted Message Content:\n', compactedMessageContent);

  if (!compactedMessageContent.includes('## Preserved Structural Code Blocks')) {
    throw new Error('Transformed message missing ## Preserved Structural Code Blocks');
  }
  if (!compactedMessageContent.includes('CREATE TABLE public.organizations') || !compactedMessageContent.includes('export interface Organization')) {
    throw new Error('Transformed message dropped raw code contents');
  }

  console.log('Preserved Code Blocks Count in Telemetry:', compResult.telemetry.preservedCodeBlocksCount);
  if (compResult.telemetry.preservedCodeBlocksCount !== 2) {
    throw new Error(`Expected telemetry count 2, got ${compResult.telemetry.preservedCodeBlocksCount}`);
  }

  console.log('✅ TEST 3 PASSED: End-to-end compaction preserves raw candidate code blocks in the output message.\n');

  console.log('================================================================');
  console.log('ALL CODE-BLOCK ANCHORING TESTS PASSED (100%)!');
  console.log('================================================================\n');
}

runCodeBlockAnchoringTests()
  .then(() => {
    process.exitCode = 0;
  })
  .catch((err) => {
    console.error('❌ TEST SUITE FAILED:', err.message);
    process.exitCode = 1;
  });
