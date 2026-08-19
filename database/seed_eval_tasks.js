import { query } from '../src/config/db.js';

export const SEED_TASKS = [
  // --- 1. CODING ---
  {
    name: 'TypeScript LRU Cache with TTL Implementation',
    category: 'coding',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Implement a complete TypeScript LRU Cache class with max capacity and optional TTL per entry in milliseconds. Include get(key), set(key, value, ttlMs?), and size() methods with O(1) time complexity.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'class LRUCache', description: 'Class definition present' },
        { check: 'get(', description: 'get method present' },
        { check: 'set(', description: 'set method present' },
        { check: 'size()', description: 'size method present' },
        { check: 'Map', description: 'O(1) Map/doubly-linked implementation' }
      ]
    }
  },
  {
    name: 'React Custom Hook useDebouncedState',
    category: 'coding',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a React custom hook `useDebouncedState<T>(initialValue: T, delayMs: number): [T, T, (val: T) => void]` that returns [currentValue, debouncedValue, setValue]. Ensure proper useEffect timer cleanup.'
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'useDebouncedState',
        'useState',
        'useEffect',
        'clearTimeout'
      ],
      similarity_threshold: 0.80
    }
  },
  {
    name: 'Exponential Backoff Fetch Wrapper',
    category: 'coding',
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a robust TypeScript function fetchWithRetry(url, options, maxRetries = 3, baseDelayMs = 1000) that retries on 5xx or network errors using exponential backoff with jitter.'
      },
      {
        role: 'assistant',
        content: 'Here is an initial implementation of fetchWithRetry.'
      },
      {
        role: 'user',
        content: 'Make sure it does NOT retry on 4xx client errors (like 400 or 404), only 5xx or fetch failures.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'Math.pow(2', description: 'Exponential delay factor' },
        { check: 'Math.random()', description: 'Jitter randomized spread' },
        { check: 'status >= 500', description: '5xx check filtering' }
      ]
    }
  },

  // --- 2. DEBUGGING ---
  {
    name: 'Fix Async Race Condition in React Data Fetching',
    category: 'debugging',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: `Fix the race condition in this component where switching tabs quickly causes stale API responses to overwrite fresh ones:
function UserProfile({ userId }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    fetchUser(userId).then(res => setData(res));
  }, [userId]);
  return <div>{data?.name}</div>;
}`
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'isCancelled',
        'return () =>',
        'setData'
      ],
      similarity_threshold: 0.75
    }
  },
  {
    name: 'Fix Node.js Event Loop Memory Leak in EventEmitter',
    category: 'debugging',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: `Identify and fix the memory leak in this singleton listener setup:
class MetricsCollector {
  constructor(eventBus) {
    this.bus = eventBus;
    this.bus.on('metric', (m) => this.record(m));
  }
}
Provide the fix with a teardown/dispose method.`
      }
    ],
    success_criteria: {
      type: 'model_graded',
      rubric: 'Must identify that anonymous arrow functions cannot be removed without a stored reference, and implement a dispose()/destroy() method with this.bus.removeListener or this.bus.off.'
    }
  },

  // --- 3. DATABASE ---
  {
    name: 'PostgreSQL Upsert with Conditional Delta Increment',
    category: 'database',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a PostgreSQL SQL query to upsert into `org_token_usage (org_id, date_bucket, total_tokens, total_cost_usd)`. If the row exists for (org_id, date_bucket), increment total_tokens and total_cost_usd by EXCLUDED values and update updated_at = NOW().'
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'INSERT INTO org_token_usage',
        'ON CONFLICT',
        'DO UPDATE SET',
        'org_token_usage.total_tokens'
      ],
      similarity_threshold: 0.75
    }
  },
  {
    name: 'Indexed Multi-Tenant Audit Query Optimization',
    category: 'database',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Given a 10M row table `audit_logs (id, org_id, created_at, action_type, metadata)`, write the optimal composite B-Tree index for queries filtering by `WHERE org_id = $1 AND action_type = $2 ORDER BY created_at DESC LIMIT 50`.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'CREATE INDEX', description: 'Index creation statement' },
        { check: 'audit_logs', description: 'Target table' }
      ]
    }
  },

  // --- 4. API INTEGRATION ---
  {
    name: 'Stripe Webhook Signature Verification and Idempotency',
    category: 'api_integration',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write an Express route handler `POST /api/webhooks/stripe` that verifies the `stripe-signature` header using `stripe.webhooks.constructEvent(req.body, sig, endpointSecret)` with raw buffer parsing, and ensures idempotent processing of `invoice.payment_succeeded`.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'stripe.webhooks.constructEvent', description: 'Construct event call' },
        { check: 'express.raw', description: 'Raw body buffer handling' },
        { check: 'invoice.payment_succeeded', description: 'Target event handler' }
      ]
    }
  },
  {
    name: 'Anthropic Server-Sent Events Parser Transform',
    category: 'api_integration',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a Node.js Stream Transform class that parses Anthropic raw SSE chunks (e.g. event: content_block_delta, data: {...}) into structured JSON objects and extracts text delta stream chunks.'
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'Transform',
        'content_block_delta',
        'text_delta',
        '_transform'
      ],
      similarity_threshold: 0.70
    }
  },

  // --- 5. MATH ---
  {
    name: 'Token Cost and Cache Discount Calculator with Floating Point Precision',
    category: 'math',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a JavaScript function `calculateSessionCost(inputTokens, outputTokens, cacheReadTokens, rates)` where rates has `{ inputPer1M, outputPer1M, cacheReadPer1M }`. Return the exact dollar cost rounded to 6 decimal places without floating-point precision drift.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'toFixed(6)', description: 'Precision rounding' },
        { check: '1000000', description: 'Per 1M token divisor' },
        { check: 'cacheRead', description: 'Cache discount calculation' }
      ]
    }
  },
  {
    name: 'Median and 95th Percentile Latency Aggregator',
    category: 'math',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a TypeScript function `calculateLatencyPercentiles(latenciesMs: number[]): { p50: number, p90: number, p95: number, p99: number }` handling empty arrays and interpolation.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'sort((a, b) => a - b)', description: 'Array numerical sorting' },
        { check: 'p50', description: 'p50 rank' },
        { check: 'p95', description: 'p95 rank' }
      ]
    }
  },

  // --- 6. REASONING ---
  {
    name: 'Architectural Analysis: SSE Proxy vs Polling for Real-Time LLM Tokens',
    category: 'reasoning',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Compare Server-Sent Events (SSE) streaming vs HTTP Polling for an AI Gateway reverse proxying LLM completions. Evaluate connection limits, header overhead, token time-to-first-byte (TTFB), and cloud serverless timeout boundaries.'
      }
    ],
    success_criteria: {
      type: 'model_graded',
      rubric: 'Must highlight SSE persistent connection advantages for TTFB, chunked transfer encoding, contrast against polling latency penalty, and explain serverless execution duration limits (e.g. Vercel 15s-60s vs long generations).'
    }
  },
  {
    name: 'Zero-Downtime Migration Strategy for Multi-Tenant Database Partitioning',
    category: 'reasoning',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Describe a 4-stage zero-downtime database migration plan for partitioning a 500GB PostgreSQL `prompt_logs` table by `org_id` and `created_at` range while live traffic writes 100 req/sec.'
      }
    ],
    success_criteria: {
      type: 'model_graded',
      rubric: 'Must describe: 1) Creating new partitioned table structure alongside old, 2) Dual-write trigger/application layer, 3) Background backfill with batching/throttling, 4) Cutover read path and drop old triggers.'
    }
  },

  // --- 7. GENERAL ---
  {
    name: 'Environment Variable Validation with Zod Schema',
    category: 'general',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a Node.js env configuration module using Zod that validates `PORT`, `DATABASE_URL` (must be valid postgres url), `NODE_ENV` (development/production/test), and `SAASCHECK_API_KEY`. Export strongly typed `env`.'
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'z.object',
        'z.enum',
        'z.string().url',
        'process.env'
      ],
      similarity_threshold: 0.75
    }
  },
  {
    name: 'Structured JSON Logger with Secret Redaction',
    category: 'general',
    expected_turns: 1,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Create a lightweight JSON logger class with info(), warn(), and error() methods that automatically redacts API keys matching `sk-...`, `Bearer ...`, and password fields in metadata objects.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'JSON.stringify', description: 'Structured JSON output' },
        { check: 'REDACTED', description: 'Redaction string present' }
      ]
    }
  }
];

export async function seedEvalTasks() {
  console.log('=== SEEDING EVAL TASKS (UPSERT) ===');
  await query('DELETE FROM public.eval_tasks');
  let insertedCount = 0;
  for (const task of SEED_TASKS) {
    await query(
      `INSERT INTO public.eval_tasks (name, category, prompt_sequence, expected_turns, success_criteria)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        task.name,
        task.category,
        JSON.stringify(task.prompt_sequence),
        task.expected_turns,
        JSON.stringify(task.success_criteria)
      ]
    );
    insertedCount++;
  }
  console.log(`✅ Seeding complete. Inserted ${insertedCount} tasks.`);
}

if (process.argv[1]?.endsWith('seed_eval_tasks.js')) {
  seedEvalTasks()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('Seeding error:', err);
      process.exit(1);
    });
}
