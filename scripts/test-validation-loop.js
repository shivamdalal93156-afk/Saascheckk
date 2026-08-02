import { pool } from '../src/config/db.js';
import { generateWeeklyDigestForOrg } from '../src/services/weeklyDigestService.js';

// Setup Mock Environment Variables to bypass mock checks
process.env.SAASCHECK_ANALYSIS_API_KEY = 'sk-active-validation-test-key';
process.env.ANALYSIS_PROVIDER = 'openai';

// Mock DB Queries
let mockLedgerRows = [];
let mockLogRows = [];
let savedDigestRow = null;

pool.query = async (sql, params) => {
  const normalized = sql.trim().toLowerCase();
  if (normalized.includes('waste_ledger')) {
    return { rows: mockLedgerRows };
  }
  if (normalized.includes('prompt_logs')) {
    return { rows: mockLogRows };
  }
  if (normalized.includes('weekly_digests')) {
    savedDigestRow = {
      org_id: params[0],
      week_start_date: params[1],
      grounded_claims_json: JSON.parse(params[2]),
      total_waste_analyzed_usd: params[3]
    };
    return { rows: [savedDigestRow] };
  }
  return { rows: [] };
};

// Global Fetch Interceptor to return custom responses for our test scenarios
let fetchCounter = 0;
let mockResponseSequence = [];

global.fetch = async (url, options) => {
  fetchCounter++;
  const currentMock = mockResponseSequence[fetchCounter - 1];

  const body = JSON.stringify({
    choices: [
      {
        message: {
          content: JSON.stringify(currentMock || { claims: [] })
        }
      }
    ]
  });

  return {
    ok: true,
    status: 200,
    json: async () => JSON.parse(body),
    text: async () => body
  };
};

async function runScenarioA() {
  console.log('\n=====================================================================');
  console.log(' SCENARIO A: First attempt passes validation immediately');
  console.log('=====================================================================');

  // Evidence contains express framework installation
  mockLedgerRows = [{
    session_id: 'session-123',
    project_name: 'express-app',
    loop_waste_usd: '2.50',
    missed_cache_savings_usd: '0.00',
    discarded_output_usd: '0.00',
    structural_overhead_usd: '0.00',
    potential_optimization_usd: '0.00',
    unused_file_bloat_usd: '0.00',
    session_termination_flagged: false,
    waste_detected_usd: '2.50',
    last_computed_at: new Date()
  }];
  
  mockLogRows = [{
    id: 1,
    prompt_text: 'install express framework',
    input_tokens: 100,
    output_tokens: 50,
    created_at: new Date()
  }];

  fetchCounter = 0;
  mockResponseSequence = [
    // Attempt 1: Valid claim matching prompt terms ("install", "express") and category ("DEBUG_LOOP")
    {
      claims: [
        {
          claim: "The developer attempted to install express framework",
          evidence_row_ids: ["session-123"],
          category_enum: "DEBUG_LOOP",
          confidence: 0.95
        }
      ]
    }
  ];

  const result = await generateWeeklyDigestForOrg('test-org');
  console.log('\nResult Saved to Database:');
  console.log(JSON.stringify(result.grounded_claims_json, null, 2));
}

async function runScenarioB() {
  console.log('\n=====================================================================');
  console.log(' SCENARIO B: First attempt fails validation, retry corrects and passes');
  console.log('=====================================================================');

  // Evidence contains express framework installation
  mockLedgerRows = [{
    session_id: 'session-123',
    project_name: 'express-app',
    loop_waste_usd: '2.50',
    missed_cache_savings_usd: '0.00',
    discarded_output_usd: '0.00',
    structural_overhead_usd: '0.00',
    potential_optimization_usd: '0.00',
    unused_file_bloat_usd: '0.00',
    session_termination_flagged: false,
    waste_detected_usd: '2.50',
    last_computed_at: new Date()
  }];

  mockLogRows = [{
    id: 1,
    prompt_text: 'install express framework',
    input_tokens: 100,
    output_tokens: 50,
    created_at: new Date()
  }];

  fetchCounter = 0;
  mockResponseSequence = [
    // Attempt 1: Hallucinated claim referencing "redis database" (which is NOT in prompt snippets) and "CACHE_MISS" category
    {
      claims: [
        {
          claim: "The developer attempted to configure redis database cache",
          evidence_row_ids: ["session-123"],
          category_enum: "CACHE_MISS",
          confidence: 0.90
        }
      ]
    },
    // Attempt 2: Corrected claim matching prompt terms and category
    {
      claims: [
        {
          claim: "The developer attempted to install express framework",
          evidence_row_ids: ["session-123"],
          category_enum: "DEBUG_LOOP",
          confidence: 0.95
        }
      ]
    }
  ];

  const result = await generateWeeklyDigestForOrg('test-org');
  console.log('\nResult Saved to Database:');
  console.log(JSON.stringify(result.grounded_claims_json, null, 2));
}

async function runScenarioC() {
  console.log('\n=====================================================================');
  console.log(' SCENARIO C: All attempts fail validation, fallback to best prompt');
  console.log('=====================================================================');

  mockLedgerRows = [{
    session_id: 'session-123',
    project_name: 'express-app',
    loop_waste_usd: '2.50',
    missed_cache_savings_usd: '0.00',
    discarded_output_usd: '0.00',
    structural_overhead_usd: '0.00',
    potential_optimization_usd: '0.00',
    unused_file_bloat_usd: '0.00',
    session_termination_flagged: false,
    waste_detected_usd: '2.50',
    last_computed_at: new Date()
  }];

  mockLogRows = [{
    id: 1,
    prompt_text: 'install express framework',
    input_tokens: 100,
    output_tokens: 50,
    created_at: new Date()
  }];

  fetchCounter = 0;
  // All 3 attempts return ungrounded claims referencing redis
  mockResponseSequence = [
    {
      claims: [
        {
          claim: "The developer attempted to configure redis database cache",
          evidence_row_ids: ["session-123"],
          category_enum: "CACHE_MISS",
          confidence: 0.90
        }
      ]
    },
    {
      claims: [
        {
          claim: "The developer attempted to configure redis database cache",
          evidence_row_ids: ["session-123"],
          category_enum: "CACHE_MISS",
          confidence: 0.90
        }
      ]
    },
    {
      claims: [
        {
          claim: "The developer attempted to configure redis database cache",
          evidence_row_ids: ["session-123"],
          category_enum: "CACHE_MISS",
          confidence: 0.90
        }
      ]
    }
  ];

  const result = await generateWeeklyDigestForOrg('test-org');
  console.log('\nResult Saved to Database:');
  console.log(JSON.stringify(result.grounded_claims_json, null, 2));
}

async function runAll() {
  await runScenarioA();
  await runScenarioB();
  await runScenarioC();
  process.exit(0);
}

runAll().catch(e => {
  console.error(e);
  process.exit(1);
});
