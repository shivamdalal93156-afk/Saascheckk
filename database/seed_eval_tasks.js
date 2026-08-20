import { query } from '../src/config/db.js';

export const SEED_TASKS = [
  // --- 1. CODING ---
  {
    name: 'TypeScript LRU Cache with TTL Implementation',
    category: 'coding',
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Implement a complete TypeScript LRU Cache class with max capacity. Include get(key), set(key, value), and size() methods with O(1) time complexity.'
      },
      {
        role: 'assistant',
        content: 'Here is the base LRUCache class using Map for O(1) access and eviction.'
      },
      {
        role: 'user',
        content: 'Now update set() to accept an optional ttlMs parameter in milliseconds, and update get() to invalidate expired entries.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a React custom hook `useDebouncedState<T>(initialValue: T, delayMs: number): [T, T, (val: T) => void]` that returns [currentValue, debouncedValue, setValue].'
      },
      {
        role: 'assistant',
        content: 'Here is the hook implementation using useState and useEffect.'
      },
      {
        role: 'user',
        content: 'Make sure it properly cleans up the setTimeout timer when the component unmounts or currentValue changes.'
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
    expected_turns: 3,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a robust TypeScript function fetchWithRetry(url, options, maxRetries = 3, baseDelayMs = 1000) that retries on fetch failures.'
      },
      {
        role: 'assistant',
        content: 'Here is the initial fetchWithRetry implementation.'
      },
      {
        role: 'user',
        content: 'Make sure it does NOT retry on 4xx client errors (like 400 or 404), only on 5xx status codes or network exceptions.'
      },
      {
        role: 'assistant',
        content: 'Updated to check status >= 500 before retrying.'
      },
      {
        role: 'user',
        content: 'Add exponential backoff with randomized jitter (e.g. Math.pow(2, attempt) + Math.random()) to prevent thundering herd.'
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
    expected_turns: 2,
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
      },
      {
        role: 'assistant',
        content: 'To fix this, we need to track if the request is still active when the promise resolves.'
      },
      {
        role: 'user',
        content: 'Show the complete updated component using a cleanup function with an isCancelled boolean flag.'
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
    expected_turns: 3,
    prompt_sequence: [
      {
        role: 'user',
        content: 'How do I fix memory leak in Node.js event emitter when registering event listeners inside class instances?'
      },
      {
        role: 'assistant',
        content: 'Ensure listeners are removed when the object is destroyed.'
      },
      {
        role: 'user',
        content: `Still getting MaxListenersExceededWarning in Node.js:
class MetricsCollector {
  constructor(eventBus) {
    this.bus = eventBus;
    this.bus.on('metric', (m) => this.record(m));
  }
}`
      },
      {
        role: 'assistant',
        content: 'Anonymous arrow functions cannot be unhooked because removeListener requires the exact function reference.'
      },
      {
        role: 'user',
        content: 'Provide the complete class fix with a stored handler reference and dispose()/destroy() teardown method.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a PostgreSQL SQL query to upsert into `org_token_usage (org_id, date_bucket, total_tokens, total_cost_usd)` with ON CONFLICT (org_id, date_bucket).'
      },
      {
        role: 'assistant',
        content: 'Here is the standard DO UPDATE query.'
      },
      {
        role: 'user',
        content: 'Update it so it increments total_tokens and total_cost_usd by the EXCLUDED delta values and updates updated_at = NOW().'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Given a 10M row table `audit_logs (id, org_id, created_at, action_type, metadata)`, our queries are doing slow sequential scans.'
      },
      {
        role: 'assistant',
        content: 'We need a composite index matching your query WHERE and ORDER BY clauses.'
      },
      {
        role: 'user',
        content: 'Write the optimal CREATE INDEX statement for queries filtering by `WHERE org_id = $1 AND action_type = $2 ORDER BY created_at DESC LIMIT 50`.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write an Express route handler `POST /api/webhooks/stripe` that verifies the `stripe-signature` header using `stripe.webhooks.constructEvent(req.body, sig, endpointSecret)`.'
      },
      {
        role: 'assistant',
        content: 'Here is the webhook route handler.'
      },
      {
        role: 'user',
        content: 'Make sure it uses `express.raw({ type: "application/json" })` for unparsed buffer access and handles `invoice.payment_succeeded`.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a Node.js Stream Transform class that parses Anthropic raw SSE chunks.'
      },
      {
        role: 'assistant',
        content: 'Here is the base Transform stream skeleton.'
      },
      {
        role: 'user',
        content: 'Complete the `_transform` implementation so it detects `content_block_delta` events and pushes `{ text_delta }` payloads downstream.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a JavaScript function `calculateSessionCost(inputTokens, outputTokens, cacheReadTokens, rates)` where rates has `{ inputPer1M, outputPer1M, cacheReadPer1M }`.'
      },
      {
        role: 'assistant',
        content: 'Here is the basic cost calculation.'
      },
      {
        role: 'user',
        content: 'Ensure cache read tokens are discounted from base input tokens, divide by 1,000,000, and return the exact dollar cost rounded with toFixed(6) without precision drift.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a TypeScript function `calculateLatencyPercentiles(latenciesMs: number[]): { p50: number, p90: number, p95: number, p99: number }`.'
      },
      {
        role: 'assistant',
        content: 'Here is the percentiles calculation function.'
      },
      {
        role: 'user',
        content: 'Make sure it copies and sorts the array with sort((a, b) => a - b), handles empty arrays, and extracts p50, p90, p95, and p99 accurately.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Compare Server-Sent Events (SSE) streaming vs HTTP Polling for an AI Gateway reverse proxying LLM completions.'
      },
      {
        role: 'assistant',
        content: 'SSE uses a persistent HTTP connection while polling makes repeated requests.'
      },
      {
        role: 'user',
        content: 'Evaluate connection limits, header overhead, token time-to-first-byte (TTFB), and cloud serverless timeout boundaries (e.g. Vercel 15s-60s vs long generations).'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Describe a zero-downtime database migration plan for partitioning a 500GB PostgreSQL `prompt_logs` table by `org_id` and `created_at` range while live traffic writes 100 req/sec.'
      },
      {
        role: 'assistant',
        content: 'A multi-step strategy with dual-writes is recommended.'
      },
      {
        role: 'user',
        content: 'Detail the exact 4 stages: 1) New partitioned table, 2) Dual-write trigger, 3) Background backfill with batching, 4) Cutover and drop old triggers.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Write a Node.js env configuration module using Zod that validates `PORT`, `DATABASE_URL`, `NODE_ENV`, and `SAASCHECK_API_KEY`.'
      },
      {
        role: 'assistant',
        content: 'Here is the initial Zod schema.'
      },
      {
        role: 'user',
        content: 'Make sure `DATABASE_URL` uses `z.string().url()`, `NODE_ENV` uses `z.enum(["development", "production", "test"])`, and it validates against `process.env`.'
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
    expected_turns: 2,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Create a lightweight JSON logger class with info(), warn(), and error() methods.'
      },
      {
        role: 'assistant',
        content: 'Here is the base logger implementation.'
      },
      {
        role: 'user',
        content: 'Add automatic secret redaction so API keys matching `sk-...` and Bearer tokens are replaced with "[REDACTED]" in the output JSON.stringify calls.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'JSON.stringify', description: 'Structured JSON output' },
        { check: 'REDACTED', description: 'Redaction string present' }
      ]
    }
  },

  // --- 8. LONG MULTI-TURN SESSIONS (6+ turns with Superseded State & Tool Outputs) ---
  {
    name: 'Multi-Turn Full-Stack Refactor with Superseded File States',
    category: 'coding',
    expected_turns: 7,
    prompt_sequence: [
      {
        role: 'user',
        content: 'We need to build a distributed rate limiting middleware in TypeScript for Express using Redis with sliding window algorithm.'
      },
      {
        role: 'assistant',
        content: 'I will help design the distributed rate limiter. Let us start by examining the current implementation.'
      },
      {
        role: 'user',
        content: `<file path="src/middleware/rateLimiter.ts">
export class RateLimiter {
  private count = 0;
  check(req, res, next) {
    this.count++;
    next();
  }
}
</file>
Replace this in-memory mock with an ioredis connection pool and multi pipeline.`
      },
      {
        role: 'assistant',
        content: 'Here is the updated RateLimiter with ioredis pipeline implementation.'
      },
      {
        role: 'user',
        content: `<tool_result name="npm_test">
TypeError: redis.multi is not a function
    at RateLimiter.consume (src/middleware/rateLimiter.ts:42:15)
    at Context.<anonymous> (test/rateLimiter.test.ts:18:24)
</tool_result>
The test suite failed with the above stack trace. We need to fix the mock instantiation in the test suite and update the rate limiter to use Redis cluster-safe Lua scripts.`
      },
      {
        role: 'assistant',
        content: 'Fixed the Redis pipeline by wrapping the atomic token decrement in an EVALSHA Lua script.'
      },
      {
        role: 'user',
        content: 'Now provide the final production `src/middleware/rateLimiter.ts` including `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` HTTP headers, custom key generators by IP or API key, and sliding window rate limiting.'
      }
    ],
    success_criteria: {
      type: 'test_pass',
      test_assertions: [
        { check: 'RateLimiter', description: 'RateLimiter class definition' },
        { check: 'ioredis', description: 'Redis connection client' },
        { check: 'X-RateLimit-Remaining', description: 'HTTP headers for rate limit remaining' },
        { check: 'sliding', description: 'Sliding window algorithm logic' }
      ]
    }
  },
  {
    name: 'Multi-Stage Microservice Migration with Obsolete Debug Traces',
    category: 'debugging',
    expected_turns: 6,
    prompt_sequence: [
      {
        role: 'user',
        content: 'We are migrating a legacy gRPC service to a high-performance Fastify REST service with PostgreSQL connection pooling.'
      },
      {
        role: 'assistant',
        content: 'I will guide the gRPC to Fastify migration. Let us review the target route definitions.'
      },
      {
        role: 'user',
        content: `<file path="src/routes/customers.ts">
export async function customerRoutes(fastify) {
  fastify.get('/customers', async () => ({ status: 'pending' }));
}
</file>
<tool_result name="server_log">
[DEBUG] [2026-08-20T10:00:00Z] FST_ERR_CTP_INVALID_MEDIA_TYPE: Unsupported Media Type: application/grpc
[DEBUG] Stack trace: fastify/lib/contentTypeParser.js:142
</tool_result>
Add JSON body parser to fix the content-type error and integrate pg-pool connection pool query.'`
      },
      {
        role: 'assistant',
        content: 'Content type parser configured and basic pool query added.'
      },
      {
        role: 'user',
        content: 'Now update `src/routes/customers.ts` with cursor-based pagination using `before` and `after` opaque base64 tokens, limit clamping between 1 and 100, and Zod query string validation.'
      },
      {
        role: 'assistant',
        content: 'Added cursor pagination with Zod schema validation.'
      },
      {
        role: 'user',
        content: 'Complete the entire `src/routes/customers.ts` file with cursor pagination, Zod schema validation, pg-pool query execution, and robust error handling.'
      }
    ],
    success_criteria: {
      type: 'diff_match',
      required_snippets: [
        'customerRoutes',
        'cursor',
        'pg-pool',
        'zod',
        'fastify'
      ],
      similarity_threshold: 0.70
    }
  },
  {
    name: 'Iterative State Machine Engine with Deprecated Intermediate Specs',
    category: 'reasoning',
    expected_turns: 6,
    prompt_sequence: [
      {
        role: 'user',
        content: 'Design a deterministic, fault-tolerant Payment State Machine in TypeScript for managing async webhook transactions.'
      },
      {
        role: 'assistant',
        content: 'Here is the initial 3-state transition skeleton (PENDING -> SUCCESS / FAILED).'
      },
      {
        role: 'user',
        content: 'Spec v1 is deprecated. Spec v2 requires 5 explicit states: `INITIATED`, `AUTHORIZED`, `CAPTURED`, `VOIDED`, and `CHARGEBACK`, with idempotent replay guarantees.'
      },
      {
        role: 'assistant',
        content: 'Updated state diagram to support the 5 lifecycle states with transition guard checks.'
      },
      {
        role: 'user',
        content: 'We noticed a race condition where out-of-order webhook delivery causes `CHARGEBACK` or `CAPTURE` events to arrive before `AUTHORIZE` completes. Explain how out-of-order event buffering works.'
      },
      {
        role: 'assistant',
        content: 'Out-of-order webhooks are placed in a pending event buffer keyed by idempotency key until prerequisites are satisfied.'
      },
      {
        role: 'user',
        content: 'Write the complete TypeScript implementation of `PaymentStateMachine` class with transition table, out-of-order event buffering queue, and transition guards.'
      }
    ],
    success_criteria: {
      type: 'model_graded',
      rubric: 'Must implement PaymentStateMachine class with explicit states (INITIATED, AUTHORIZED, CAPTURED, VOIDED), transition guards, out-of-order event buffering queue, and idempotency guarantees.'
    }
  }
];

export async function seedEvalTasks() {
  console.log('=== SEEDING MULTI-TURN EVAL TASKS (UPSERT) ===');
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
  console.log(`✅ Multi-turn seeding complete. Inserted ${insertedCount} multi-turn tasks.`);
}

if (process.argv[1]?.endsWith('seed_eval_tasks.js')) {
  seedEvalTasks()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('Seeding error:', err);
      process.exit(1);
    });
}
