# SaaSCheck — Full Codebase Deep Trace (Master Understanding Document)

> **Document Classification**: Architecture & Execution Deep Trace  
> **Target Audience**: Senior Engineers, Technical Architects, Systems Auditors  
> **Source Files**: `src/**`, `frontend/src/**`, `database/**`  
> **Status**: Comprehensive Read-Only Trace with File & Line Citations  

---

## Table of Contents

1. [Repo Map & Architecture Layout](#1-repo-map--architecture-layout)
2. [Core Execution Flow: Single Proxy API Request End-to-End](#2-core-execution-flow-single-proxy-api-request-end-to-end)
   - [2.1 Entry Point & HTTP Transport Layer](#21-entry-point--http-transport-layer)
   - [2.2 Authentication & Key Resolution Pipeline](#22-authentication--key-resolution-pipeline)
   - [2.3 Pre-Forward Optimization Pipeline (Execution Order & Eligibility)](#23-pre-forward-optimization-pipeline-execution-order--eligibility)
     - [Optimizer 1: Eval Harness & Cache Eligibility Gate](#optimizer-1-eval-harness--cache-eligibility-gate)
     - [Optimizer 2: Cache-Breakpoint Optimizer](#optimizer-2-cache-breakpoint-optimizer)
     - [Optimizer 3: Diff-Based Context Reconstruction](#optimizer-3-diff-based-context-reconstruction)
     - [Optimizer 4: Context Compaction & Routing Bridge](#optimizer-4-context-compaction--routing-bridge)
     - [Optimizer 5: Exact & Semantic Response Caching](#optimizer-5-exact--semantic-response-caching)
     - [Optimizer 6: Model Auto-Routing Engine](#optimizer-6-model-auto-routing-engine)
   - [2.4 Reasoning-Effort Optimizer (Shadow Mode Execution)](#24-reasoning-effort-optimizer-shadow-mode-execution)
   - [2.5 Upstream Provider Dispatch & Schema Translation](#25-upstream-provider-dispatch--schema-translation)
   - [2.6 Cascade Failure Escalation & Pre-Stream Refusal Traps](#26-cascade-failure-escalation--pre-stream-refusal-traps)
   - [2.7 Response Streaming, Parsing & Client Handover](#27-response-streaming-parsing--client-handover)
   - [2.8 Asynchronous Accounting & Telemetry Logging](#28-asynchronous-accounting--telemetry-logging)
3. [Major System Workflows](#3-major-system-workflows)
   - [3.1 Auth & Developer Onboarding Flow](#31-auth--developer-onboarding-flow)
   - [3.2 Admin & Dashboard Data Flow](#32-admin--dashboard-data-flow)
   - [3.3 Real-Time Alerts & Notification Polling](#33-real-time-alerts--notification-polling)
   - [3.4 Weekly AI Cost Digest Service](#34-weekly-ai-cost-digest-service)
   - [3.5 Cascading Similarity Loop Detection Engine](#35-cascading-similarity-loop-detection-engine)
4. [Dormant, Disabled & Feature-Flagged Inventory](#4-dormant-disabled--feature-flagged-inventory)
5. [Architectural Flags, Anomalies & Questions for Engineering](#5-architectural-flags-anomalies--questions-for-engineering)

---

## 1. Repo Map & Architecture Layout

Below is the directory map of the SaaSCheck codebase (2–3 levels deep) outlining the primary responsibility of each subsystem:

```
new_saascheck/
├── src/                                  # Express Backend Core Application
│   ├── app.js                           # Express entry point, middleware registration, process crash guards, background job runner
│   ├── config/
│   │   ├── db.js                        # PostgreSQL connection pool (pg.Pool) with automatic reconnect & query wrappers
│   │   └── encrypt.js                   # AES-256-GCM encryption/decryption utilities for customer upstream API keys
│   ├── middleware/
│   │   ├── auth.js                      # JWT validation (requireAuth) and RBAC admin assertion (requireAdmin)
│   │   └── rateLimiter.js               # Sub-millisecond in-memory token bucket rate limiter (requests/min + tokens/min)
│   ├── routes/
│   │   ├── auth.js                      # Signup, login, OAuth callbacks, workspace invites, and invite acceptance
│   │   ├── evalHarness.js               # Internal test suite runner and regression comparative harness
│   │   ├── infra-usage.js               # Ingestion & retrieval endpoints for Plane 1 infrastructure telemetry (Datadog/Vercel)
│   │   ├── integrations.js              # Third-party integration connector CRUD, key storage, and manual polling triggers
│   │   ├── manual-spend.js              # CRUD endpoints for manually logged SaaS software subscriptions
│   │   ├── orgs.js                      # Workspace management, member assignment, daily comparison PDF data, and alerts
│   │   ├── proxy.js                     # Core AI proxy routing engine (OpenAI, Anthropic, Bedrock, Gemini compatible)
│   │   └── usage.js                     # Historical token usage aggregation endpoints
│   ├── services/
│   │   ├── anthropic.js                 # Anthropic Messages API client connector
│   │   ├── backgroundJobs.js            # Periodic setTimeout loops for integration syncing and batch pipelines
│   │   ├── batchApiService.js           # Async Batch API offloading service (24h SLA discount management)
│   │   ├── cacheBreakpointOptimizer.js  # Anthropic prompt caching breakpoint planner (ephemeral 5m/1h breakpoints)
│   │   ├── cacheEligibilityService.js   # Deterministic personalization & temperature cache exclusion checks
│   │   ├── cacheStreamEmitter.js        # SSE chunk synthetic replayer for cached streaming responses
│   │   ├── contextCompactionService.js  # Multi-turn context summarizer and heterogeneous routing transition bridge
│   │   ├── contextMemoryService.js      # Session-level context memory and state tracker
│   │   ├── datadog.js                   # Datadog API parser and cost synchronizer
│   │   ├── diffContextService.js        # Unified diff compressor for repeat file attachments
│   │   ├── digestEmailService.js        # Resend-backed weekly digest email dispatcher
│   │   ├── embeddingService.js          # Text embedding generator with vector DB cache and platform failover
│   │   ├── evalHarnessService.js        # Baseline vs optimized golden prompt eval benchmark engine
│   │   ├── exactCacheService.js         # Exact SHA-256 and Semantic vector cosine similarity response cache
│   │   ├── github.js                    # GitHub Copilot & Actions API parser and spend synchronizer
│   │   ├── groundingCheck.js            # Semantic grounding assertion engine preventing LLM hallucination
│   │   ├── integrationSync.js           # Generic dispatcher for polling active infrastructure integrations
│   │   ├── llmlinguaProcessor.js        # LLMLingua-2 prompt compression background worker
│   │   ├── loopDetector.js              # Cascading Jaccard & Cosine prompt repeat/loop detector
│   │   ├── loopVerificationService.js   # Verification engine for confirmed loop breakout solutions
│   │   ├── mistral.js                   # Mistral API client connector
│   │   ├── modelCatalogService.js       # Live dynamic pricing & model capability catalog
│   │   ├── modelPricingService.js       # Static pricing table and token cost calculator
│   │   ├── modelRoutingService.js       # Complexity-based model routing and cascade escalation engine
│   │   ├── openai.js                    # OpenAI Chat Completions API client connector
│   │   ├── reasoningEffortOptimizer.js  # Reasoning-effort / thinking-budget downgrade engine (Shadow Mode)
│   │   ├── repeatContextDetector.js     # Exact duplicate prompt payload detector
│   │   ├── scheduler.js                 # Exponential backoff retry execution wrapper
│   │   ├── schemaTranslationService.js  # Bidirectional schema translator (Anthropic <-> OpenAI <-> Gemini) & SSE transforms
│   │   ├── smartStrippingService.js     # AST-aware code comment and whitespace stripper
│   │   ├── suggestionGenerator.js       # DeepSeek-backed "I'm Stuck" breakout generator
│   │   ├── taskClassifier.js            # Heuristic & embedding-based prompt complexity classifier (1-5 score)
│   │   ├── twilio.js                    # Twilio usage parser and cost synchronizer
│   │   ├── vercel.js                    # Vercel usage parser and cost synchronizer
│   │   ├── wasteLedgerService.js        # 4-signal waste auditor and verified total savings calculator
│   │   └── weeklyDigestService.js       # Daily prompt-comparison report generator and weekly AI insights compiler
│   └── utils/
│       └── backendCache.js              # In-memory LRU/TTL cache for developer keys, budgets, routing sessions, and catalogs
├── frontend/src/                         # React 18 + Vite SPA Frontend
│   ├── main.jsx                         # React DOM root entry point
│   ├── App.jsx                          # Main shell, tab router, workspace state, profile dropdown, 60s alert polling loop
│   ├── AuthPage.jsx                     # Login, signup (organisation, developer, single_person), and invite acceptance form
│   ├── Dashboard.jsx                    # Executive dashboard: Total Spend, Auto-Routing Savings, Total Saved, PDF digest
│   ├── DeveloperPortal.jsx              # Developer virtual key management, routing toggle, stuck assist, prompt history
│   ├── ServicesTab.jsx                  # Upstream API key services list and SaaS subscription management table
│   ├── IntegrationsTab.jsx              # Infrastructure connectors (Datadog, GitHub, Vercel, Twilio) and batch key generator
│   ├── BudgetAlertsTab.jsx              # Workspace & per-developer budget thresholds, hard block controls, loop resolution log
│   ├── TeamMembersTab.jsx               # Member list, role assignments, invite modal, and per-seat spend tracking
│   ├── TeamTab.jsx                      # Departmental team groupings and aggregated team spend
│   ├── SetupInstructionsCard.jsx       # Cross-platform CLI/IDE setup instruction generator (curl, bash, powershell, opencode, claude)
│   ├── EvalHarnessTab.jsx               # Eval harness test suite execution and comparative benchmark UI
│   ├── Documentation.jsx                # Interactive API documentation and architecture overview
│   ├── ConnectServiceModal.jsx          # Modal for adding infrastructure integration API keys
│   ├── LogSubscriptionModal.jsx         # Modal for manually logging recurring SaaS software subscriptions
│   ├── alertsTab.jsx                    # Central alerts log and anomaly tracker
│   ├── ApiUsageTab.jsx                  # Raw token usage logs table with provider/model breakdown
│   ├── PrivacyPolicy.jsx                # Public privacy policy page
│   ├── TermsOfService.jsx               # Public terms of service page
│   └── utils/
│       └── cache.js                     # Client-side in-memory stale-while-revalidate API request cache
└── database/
    ├── migrations/                      # PostgreSQL DDL migrations (001 through 054)
    ├── seed_eval_tasks.js               # Database seeder for golden evaluation tasks
    └── fact_store.json                  # Baseline benchmark fact store
```

---

## 2. Core Execution Flow: Single Proxy API Request End-to-End

This is the primary execution path of the SaaSCheck platform. It traces every step taken when a developer tool (Claude Code, Cursor, OpenCode, or custom SDK) issues an AI request to the SaaSCheck Proxy instead of calling OpenAI or Anthropic directly.

```mermaid
sequenceDiagram
    autonumber
    actor Client as Developer CLI / IDE
    participant App as Express (src/app.js)
    participant Proxy as Proxy Router (src/routes/proxy.js)
    participant Cache as Cache Layer (backendCache.js)
    participant DB as PostgreSQL DB
    participant Opt as Optimizers (1-6)
    participant Upstream as Upstream Provider (Anthropic/OpenAI)

    Client->>App: POST /api/proxy/openai-compatible/v1/chat/completions (Bearer sk-sc-dev-xxx)
    App->>Proxy: Matches route, parses JSON body (25MB limit)
    Proxy->>Cache: resolveDevKeyAuth("sk-sc-dev-xxx")
    alt Dev Key in Memory Cache
        Cache-->>Proxy: Return cached keyData
    else Cache Miss
        Proxy->>DB: SELECT * FROM developer_keys dk JOIN proxy_routes ...
        DB-->>Proxy: Return dev key & encrypted upstream key
    end
    Proxy->>Proxy: checkOrgRateLimit(orgId) (In-memory <1ms)
    Proxy->>Proxy: isBudgetExceededAndBlocked(orgId, userId)
    Proxy->>Proxy: getOrCreateSession(developerKeyId, projectName)
    
    rect rgb(240, 248, 255)
        Note over Proxy,Opt: Pre-Forward Optimization Pipeline
        Proxy->>Opt: 1. Workspace cache_eligible check
        Proxy->>Opt: 2. Model Auto-Routing: resolveModelRouting()
        Opt-->>Proxy: Rewrites req.body.model (e.g. gpt-4o -> gpt-4o-mini)
        Proxy->>Opt: 3. tryServeFromResponseCache() (Exact SHA-256 + 0.83 Semantic)
        alt Response Cache HIT
            Opt-->>Client: Return cached response (SSE or JSON), 0 upstream cost
        end
        Proxy->>Opt: 4. Diff-Context: reconstructDiffContext()
        Proxy->>Opt: 5. Context Compaction: compactSessionContext()
        Proxy->>Opt: 6. Reasoning Effort: logShadowReasoningEffortAsync() (Shadow Mode)
    end

    Proxy->>Upstream: fetch(upstreamUrl, outgoingBody, headers)
    
    alt Streaming Request (stream=true)
        Upstream-->>Proxy: First SSE chunk
        Proxy->>Opt: detectInitialRefusalOrFailure(firstChunk)
        alt Refusal / HTTP Failure
            Note over Proxy,Upstream: Cascade Escalation: Cancel cheap stream, re-fetch original model
            Proxy->>Upstream: fetch(originalModel)
        end
        Proxy->>Client: Stream SSE chunks (via Transform stream if cross-provider)
        Client-->>Proxy: Stream completed
    else Non-Streaming Request
        Upstream-->>Proxy: Full JSON response
        Proxy->>Client: Sanitized JSON response
    end

    rect rgb(255, 250, 240)
        Note over Proxy,DB: Asynchronous Post-Request Accounting (Out-of-band)
        Proxy-)DB: INSERT INTO prompt_logs (...)
        Proxy-)DB: INSERT INTO cache_breakpoint_telemetry / diff_context_telemetry / context_compaction_telemetry
        Proxy-)DB: INSERT INTO routing_suggestions_log (...)
        Proxy-)Opt: saveCompletionToResponseCache()
    end
```

---

### 2.1 Entry Point & HTTP Transport Layer

1. **HTTP Entry & Path Normalization**:
   - The Express application initializes in [`src/app.js:35`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/app.js#L35) with `app.set('trust proxy', true)`.
   - Incoming proxy requests hit the logging middleware at [`src/app.js:40-46`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/app.js#L40-L46), which inspects `req.path.startsWith('/api/proxy/')` and logs the raw `Content-Length` header.
   - Body parsing occurs at [`src/app.js:48`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/app.js#L48) with `express.json({ limit: '25mb' })` to accommodate large multi-file payloads from developer CLI sessions.
   - Dynamic CORS headers are injected at [`src/app.js:51-68`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/app.js#L51-L68), allowing `Authorization`, `X-Project-Name`, `X-Project-Path`, and `X-Api-Key`.
   - The route mounts to the router at [`src/app.js:77`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/app.js#L77) via `app.use('/api', proxyRouter)`.

2. **Route Matchers**:
   - **OpenAI Compatible**: [`src/routes/proxy.js:2592`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2592) listens on `['/proxy/openai-compatible/*', '/proxy/openai/*']`.
   - **Anthropic Compatible**: [`src/routes/proxy.js:3432`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3432) listens on `['/proxy/anthropic-compatible/*', '/proxy/anthropic/*']`.
   - **Bedrock Compatible**: [`src/routes/proxy.js:4773`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L4773) listens on `'/proxy/bedrock-compatible/*'`.

---

### 2.2 Authentication & Key Resolution Pipeline

1. **Key Extraction**:
   - In [`src/routes/proxy.js:2593-2606`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2593-L2606), the proxy extracts the virtual developer key (`sk-sc-dev-...`) from either `Authorization: Bearer <key>`, `Authorization: <key>`, or `x-api-key` / `api-key`.
   - If missing, it immediately returns HTTP 401 (`Unauthorized: Missing or invalid Authorization header`).

2. **Virtual Key Database & Memory Cache Resolution**:
   - The proxy calls `resolveDevKeyAuth(virtualKey)` defined in [`src/routes/proxy.js:2415-2442`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2415-L2442).
   - **Step 1 (Memory Cache)**: Calls `getDevKeyAuthCached(virtualKey)` in [`src/utils/backendCache.js:90`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/utils/backendCache.js#L90) with a 5-minute TTL.
   - **Step 2 (Database Fallback)**: If cache misses or fails, executes:
     ```sql
     SELECT dk.id as developer_key_id, dk.org_id, dk.status, dk.user_id, 
            r.encrypted_upstream_api_key, r.upstream_base_url, r.compatibility_mode
     FROM developer_keys dk 
     JOIN proxy_routes r ON dk.proxy_route_id = r.id 
     WHERE dk.api_key = $1
     ```
   - If no row matches, returns HTTP 401. If `devKeyData.status === 'revoked'`, returns HTTP 401 with `{ status: 'KEY_REVOKED' }` ([`src/routes/proxy.js:2614-2622`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2614-L2622)).

3. **In-Memory Rate Limiting Gate (<1ms)**:
   - Evaluated at [`src/routes/proxy.js:2627-2643`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2627-L2643) via `checkOrgRateLimit(orgId)` in [`src/middleware/rateLimiter.js:88-154`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/middleware/rateLimiter.js#L88-L154).
   - Enforces sliding-window limits: **60 requests/minute** and **50,000 tokens/minute** per workspace.
   - Injects response headers: `X-RateLimit-Limit-Requests`, `X-RateLimit-Remaining-Requests`, `X-RateLimit-Limit-Tokens`, `X-RateLimit-Remaining-Tokens`.
   - If exceeded, returns HTTP 429 (`rate_limit_exceeded`) with `Retry-After` header.

4. **Budget Threshold Block Gate**:
   - Calls `isBudgetExceededAndBlocked(orgId, userId)` in [`src/routes/proxy.js:2450-2533`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2450-L2533).
   - Checks memory cache first via `getOrgBudgetBlockedCached(orgId)`.
   - If cache misses, queries `organizations.budget_threshold_usd` and `organizations.enforcement_mode`.
   - If `enforcement_mode === 'block'` and `totalSpend > budget_threshold_usd` (aggregating `infra_usage`, `manual_spend`, and `prompt_logs`), returns HTTP 429 (`Budget threshold exceeded — contact your admin`) ([`src/routes/proxy.js:2651-2654`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2651-L2654)).
   - Checks employee-level budget in `user_roles` where `enforcement_mode === 'block'`.

5. **Decryption & Session Binding**:
   - Upstream API key is decrypted using AES-256-GCM via `decrypt(encryptedUpstreamApiKey)` in [`src/config/encrypt.js:23-42`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/config/encrypt.js#L23-L42).
   - Project name is extracted from headers `X-Project-Name` or `X-Project-Path` (default: `'default-project'`).
   - Session UUID is created or fetched via `getOrCreateSession(developerKeyId, projectName)` in [`src/routes/proxy.js:2356-2395`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2356-L2395), binding subsequent requests within a 30-minute idle window.

---

### 2.3 Pre-Forward Optimization Pipeline (Execution Order & Eligibility)

The 5 default-on optimizers and Model Routing execute in a deterministic pipeline before the request touches the upstream provider:

| Order | Optimizer / Engine | Target Protocols | Gating Condition (Database Flag) | Primary Transformation |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Eval Harness & Cache Eligibility Gate** | All | `organizations.cache_eligible = true` | Validates deterministic cache safety (temperature, personalization) |
| **2** | **Model Auto-Routing** | OpenAI, Anthropic, Bedrock | `model_routing_preferences.enabled = true` | Rewrites `req.body.model` to cheaper model based on task complexity (1-5) |
| **3** | **Exact & Semantic Response Caching** | OpenAI, Anthropic | `cache_eligible = true` & `isCacheEligible()` | Serves cached response immediately (0 upstream calls) if hit |
| **4** | **Cache-Breakpoint Optimizer** | Anthropic Native | `organizations.cache_breakpoint_optimizer = true` | Injects up to 4 `cache_control: { type: 'ephemeral' }` blocks |
| **5** | **Diff-Based Context Reconstruction** | OpenAI, Anthropic | `organizations.diff_context_reconstruction = true` | Replaces large repeat file attachments with verified unified diffs |
| **6** | **Context Compaction & Routing Bridge** | OpenAI, Anthropic | `organizations.context_compaction = true` | Summarizes old turns (>15k tokens or routing transition) |

---

#### Optimizer 1: Eval Harness & Cache Eligibility Gate
- **Source**: [`src/services/cacheEligibilityService.js:10-70`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/cacheEligibilityService.js#L10-L70) & [`src/routes/proxy.js:85-105`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L85-L105)
- **Eligibility Check**:
  ```javascript
  const wsRes = await query('SELECT cache_eligible FROM public.organizations WHERE id = $1', [orgId]);
  const isWsEligible = wsRes.rows[0]?.cache_eligible === true;
  ```
  Plus `isCacheEligible()` checks:
  1. `temperature === 0` (or `<= 0.2` if allowed). Non-zero temperatures are rejected.
  2. `presence_penalty === 0` and `frequency_penalty === 0`.
  3. No personalized regex patterns (`/my name is/i`, `/my email is/i`, `/current time/i`).
- **Effect**: If ineligible, bypasses response caching completely.

---

#### Optimizer 2: Model Auto-Routing Engine
- **Source**: [`src/services/modelRoutingService.js:660-800`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/modelRoutingService.js#L660-L800) & [`src/routes/proxy.js:2708-2728`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2708-L2728)
- **Eligibility Check**:
  Queries `model_routing_preferences` for `(org_id, developer_key_id)` where `enabled = true`.
- **Logic**:
  1. Classifies prompt complexity into a score of 1 to 5 (`classifyComplexity` in [`src/services/taskClassifier.js:42`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/taskClassifier.js#L42)).
  2. If `complexityScore >= 4`, routing is skipped (`high_complexity_score`).
  3. Matches category (e.g. `'general'`, `'debugging'`) against `public.model_benchmark_scores`.
  4. Selects cheaper candidate (e.g. `gpt-4o` -> `deepseek-v4-flash` or `gpt-4o-mini`) from `CHEAPER_MODEL_CANDIDATES` ([`src/services/modelRoutingService.js:58-140`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/modelRoutingService.js#L58-L140)).
  5. Computes net savings accounting for cold prompt cache on model switch (`calculateSavings`).
- **Transformation**: Mutates `req.body.model = routingRes.targetModel` before the upstream call.

---

#### Optimizer 3: Exact & Semantic Response Caching
- **Source**: [`src/services/exactCacheService.js:160-460`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/exactCacheService.js#L160-L460) & [`src/routes/proxy.js:83-150`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L83-L150)
- **Execution Order**: Runs immediately after Model Routing (so exact cache key reflects routed model).
- **Lookup Tier 1 (Exact Match)**:
  - Normalizes request body via `normalizeRequestForCache()` (stripping non-deterministic fields: `session_id`, `request_id`, `stream`, `cache_control`).
  - Computes SHA-256 hash and queries `public.response_cache` WHERE `request_hash = $1`.
- **Lookup Tier 2 (Semantic Match - 0.83 Static Threshold)**:
  - If Tier 1 misses, computes 768-dimensional embedding of the user query (`generateEmbedding` with strict 200ms timeout).
  - Queries `public.response_cache` for `(1 - (embedding <=> query_vector)) >= 0.83` matching `system_prompt_hash`.
- **Hit Handover**:
  - If a hit occurs, calls `emitCachedResponse(res, cachedRow.response_body, req.body.stream)` in [`src/services/cacheStreamEmitter.js:15-180`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/cacheStreamEmitter.js#L15-L180).
  - Injects headers: `x-saascheck-cache-hit: exact|semantic`, `x-saascheck-cache-saved-usd`, `x-saascheck-cache-saved-tokens`.
  - Terminates request lifecycle immediately — **zero upstream calls made**.

---

#### Optimizer 4: Cache-Breakpoint Optimizer
- **Source**: [`src/services/cacheBreakpointOptimizer.js:27-238`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/cacheBreakpointOptimizer.js#L27-L238) & [`src/routes/proxy.js:3653-3667`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3653-L3667)
- **Eligibility Check**:
  `isWorkspaceOptimizerEligible(orgId, developerKeyId)` queries `organizations.cache_breakpoint_optimizer` (default `true`).
- **Transformation**:
  - Only applies to Anthropic-bound requests (`targetProvider === 'anthropic'`).
  - Evaluates message boundaries and computes a plan with up to 4 breakpoints:
    1. System prompt (`target: 'system'`)
    2. Tool definitions (`target: 'tools'`)
    3. Project documentation / CLAUDE.md in turn 0
    4. Stable multi-turn prefix (Turn $N-2$)
  - Injects `cache_control: { type: 'ephemeral', ttl: '5m'|'1h' }` into candidate blocks.

---

#### Optimizer 5: Diff-Based Context Reconstruction
- **Source**: [`src/services/diffContextService.js:98-250`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/diffContextService.js#L98-L250) & [`src/routes/proxy.js:2863-2875`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2863-L2875)
- **Eligibility Check**:
  `isDiffOptimizerEligible(orgId, developerKeyId)` queries `organizations.diff_context_reconstruction` (default `true`).
- **Transformation**:
  - Scans `messages` for file attachment tags (`<file path="...">...</file>`).
  - If a file exceeds 100 lines or 2,000 characters and was sent in a prior turn of this session, calculates structured unified diff (`Diff.createPatch`).
  - Asserts strict bidirectional reconstructibility: applies patch to baseline file and compares SHA-256 hash. If verification matches 100%, replaces full file content with `<file_diff path="...">`. If verification fails, fails open and retains full file.

---

#### Optimizer 6: Context Compaction & Routing Bridge
- **Source**: [`src/services/contextCompactionService.js:62-450`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/contextCompactionService.js#L62-L450) & [`src/routes/proxy.js:2879-2895`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2879-L2895)
- **Eligibility Check**:
  `isCompactionEligible(orgId, developerKeyId)` queries `organizations.context_compaction` (default `true`).
- **Transformation**:
  - Triggers if old turn history tokens exceed `DEFAULT_TOKEN_THRESHOLD` (15,000 tokens) OR if a heterogeneous model routing transition occurs (`isRoutingTransition === true`).
  - Preserves the last 4 turns (`DEFAULT_RECENT_WINDOW`) verbatim.
  - Extracts code fences, tool calls, and file paths from older turns.
  - Generates model-graded compaction summary with grounding validation (`groundingCheck.js`). Replaces turns $0 \dots N-5$ with a unified system summary turn.

---

### 2.4 Reasoning-Effort Optimizer (Shadow Mode Execution)

- **Source**: [`src/services/reasoningEffortOptimizer.js:42-140`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/reasoningEffortOptimizer.js#L42-L140) & [`src/routes/proxy.js:2758-2816`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2758-L2816) (OpenAI) / [`src/routes/proxy.js:3558-3614`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3558-L3614) (Anthropic)
- **Current Operational Mode**: **Shadow Mode Only** (with 5% live canary for non-coding `'general'` category only).
- **Execution Path**:
  1. Extracts incoming reasoning intent (`reasoning_effort` for OpenAI or `thinking.budget_tokens` for Anthropic) via `extractCanonicalReasoning(req.body)`.
  2. If client sent no reasoning parameter, passes through untouched (`no_reasoning_requested`).
  3. If `complexityScore >= 4`, passes through untouched (`high_complexity_safety_floor`).
  4. Calls `getOptimizedReasoningEffort()`. If low complexity ($Score \le 2$) and high reasoning requested, computes hypothetical downgrade to `'low'` (2,048 tokens).
  5. **Shadow Mode Logging**: Calls `logShadowReasoningEffortAsync()` in [`src/services/reasoningEffortOptimizer.js:421-473`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/reasoningEffortOptimizer.js#L421-L473), which inserts the decision into `public.shadow_reasoning_effort_log`.
  6. **Confirmation**: For all production coding and high-complexity traffic, **the live payload is NOT modified**; the original client reasoning settings are passed upstream unaltered.

---

### 2.5 Upstream Provider Dispatch & Schema Translation

1. **Protocol & Schema Translation**:
   - If an incoming Anthropic request is routed to a non-Anthropic model, calls `anthropicRequestToHub(req.body)` in [`src/services/schemaTranslationService.js:120`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/schemaTranslationService.js#L120) to convert Claude messages and tool definitions to OpenAI Hub JSON format.
   - If an incoming OpenAI request is routed to Gemini, calls `hubRequestToGemini(req.body)` in [`src/services/schemaTranslationService.js:310`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/schemaTranslationService.js#L310).
   - If an incoming OpenAI request is routed to Anthropic, calls `hubRequestToAnthropic(req.body)` in [`src/services/schemaTranslationService.js:210`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/schemaTranslationService.js#L210).

2. **Upstream HTTP Fetch Execution**:
   - Executed at [`src/routes/proxy.js:2949-2955`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2949-L2955) (OpenAI) and [`src/routes/proxy.js:3790-3800`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3790-L3800) (Anthropic).
   - Wrapped with an `AbortController` signal linked to client disconnect:
     ```javascript
     const onClientClose = () => {
       if (!res.writableEnded) {
         clientAborted = true;
         controller.abort();
       }
     };
     res.on('close', onClientClose);
     ```
   - Global fetch timeout is 30,000ms (`setTimeout(() => controller.abort(), 30000)`).

---

### 2.6 Cascade Failure Escalation & Pre-Stream Refusal Traps

- **Source**: [`src/routes/proxy.js:2969-3070`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2969-L3070)
- **Problem Solved**: Lightweight routed models (e.g. DeepSeek/Flash) occasionally refuse complex system prompts or throw initial 4xx/5xx HTTP errors before streaming tokens.
- **Pre-Stream Refusal Detection**:
  - For auto-routed streaming requests, the proxy reads the first chunk from `upstreamResponse.body.getReader()`.
  - Evaluates `detectInitialRefusalOrFailure(initialChunkText, upstreamResponse.status)` in [`src/services/modelRoutingService.js:382-404`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/modelRoutingService.js#L382-L404).
  - Detects refusal phrases (`"cannot assist"`, `"unable to process"`, `"as an ai"`, `"cannot fulfill"`) or HTTP errors.
- **Cascade Escalation Execution**:
  - If a refusal is detected, immediately cancels the cheap model reader (`activeReader.cancel()`).
  - Sets `wasEscalated = true` and `req.body.model = originalModel`.
  - Re-issues a fresh upstream HTTP `fetch()` call to the **original, high-tier model** (e.g. `gpt-4o` or `claude-3-5-sonnet`).
  - Charges wasted tokens to `wastedCheapInputTokens` and logs `routingMiss: true, escalatedToOriginal: true` to `model_routing_decisions`.

---

### 2.7 Response Streaming, Parsing & Client Handover

1. **Streaming Handover (`req.body.stream = true`)**:
   - Sanitize and write SSE response headers at [`src/routes/proxy.js:3081-3083`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3081-L3083):
     `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`.
   - **Cross-Provider SSE Translation**:
     - Google to OpenAI: `GeminiToHubSseTransform` piped to `res` ([`src/routes/proxy.js:3089-3091`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3089-L3091)).
     - Anthropic to OpenAI: `AnthropicToHubSseTransform` piped to `res` ([`src/routes/proxy.js:3124-3126`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3124-L3126)).
   - **Native SSE Passthrough**:
     - Chunks are piped directly to `res.write(value)`.
     - An in-memory SSE parser concurrently extracts `delta.content`, `finish_reason`, and `usage` object without blocking stream transport.

2. **Non-Streaming Handover (`req.body.stream = false`)**:
   - Buffers full JSON response text via `upstreamResponse.text()` ([`src/routes/proxy.js:3334`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3334)).
   - If cross-provider translation is required, calls `anthropicResponseToHub()` or `geminiResponseToHub()`.
   - Dispatches sanitized headers and body via `sendSanitizedUpstreamResponse()` ([`src/routes/proxy.js:3352`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3352)).

---

### 2.8 Asynchronous Accounting & Telemetry Logging

All accounting and telemetry writes occur **after** response delivery (or out-of-band during stream termination), ensuring zero latency impact on token delivery:

1. **`prompt_logs` Primary Insert**:
   - Handled in `logRequestAsync()` at [`src/routes/proxy.js:2050-2264`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2050-L2264).
   - Secret redaction runs on prompt and completion text (`redactSecrets` in [`src/services/weeklyDigestService.js:28`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/weeklyDigestService.js#L28)).
   - Writes the following columns to `public.prompt_logs`:
     `org_id`, `developer_key_id`, `session_id`, `provider`, `model`, `prompt_text`, `completion_text`, `input_tokens`, `output_tokens`, `cost_usd`, `project_name`, `cost_is_estimated`, `cache_read_tokens`, `cache_creation_tokens`, `attached_files_meta`, `developer_turn_number`, `context_compacted`, `batch_warning`.
   - **Defensive Token Floor**: If output tokens resolve to 0 despite receiving stream chunks, charges a baseline defensive floor of 2 tokens per chunk ([`src/routes/proxy.js:2078-2084`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2078-L2084)).

2. **Rate Limiter Memory Pool Update**:
   - Calls `recordActualTokenUsage(orgId, totalTurnTokens)` in [`src/middleware/rateLimiter.js:156-175`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/middleware/rateLimiter.js#L156-L175), updating the in-memory token window.

3. **Telemetry Table Writes (Asynchronous)**:
   - `public.diff_context_telemetry`: Logged via `logDiffContextTelemetry()` ([`src/routes/proxy.js:3260`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3260)).
   - `public.context_compaction_telemetry`: Logged via `logContextCompactionTelemetry()` ([`src/routes/proxy.js:3269`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3269)).
   - `public.cache_breakpoint_telemetry`: Logged via `logCacheBreakpointTelemetry()` ([`src/routes/proxy.js:4012`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L4012)).
   - `public.routing_suggestions_log`: Logged via `logRoutingDecisionAsync()` ([`src/routes/proxy.js:3289`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3289)).
   - `public.shadow_reasoning_effort_log`: Logged via `logShadowReasoningEffortAsync()` ([`src/routes/proxy.js:2804`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2804)).

4. **Response Cache Population**:
   - If request was cache-eligible and output completed successfully, calls `saveCompletionToResponseCache(orgId, req.body, responseData, totalTokens)` at [`src/routes/proxy.js:3315`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L3315), inserting into `public.response_cache` with a 24-hour TTL.

---

## 3. Major System Workflows

### 3.1 Auth & Developer Onboarding Flow

```
[Signup / Invite] -> [Database Record Creation] -> [Auto-Provisioning] -> [Setup Instructions Card]
```

1. **User Registration (`POST /api/auth/signup`)**:
   - Located in [`src/routes/auth.js:67-184`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L67-L184).
   - Validates email and password ($\ge 6$ chars), hashes password via `bcrypt.hash(password, 10)`.
   - Inserts record into `auth.users` with `gen_random_uuid()` and JSON metadata.
   - **Account Type Branching**:
     - `organisation` or `single_person`: Creates workspace row in `public.organizations` with default flags:
       `cache_eligible = true`, `cache_breakpoint_optimizer = true`, `diff_context_reconstruction = true`, `context_compaction = true` ([`src/routes/auth.js:138-142`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L138-L142)).
     - Auto-inserts workspace-level Model Routing preference (`enabled = true`) in `public.model_routing_preferences` ([`src/routes/auth.js:146-150`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L146-L150)).
     - Auto-provisions default team (`'Engineering'` or `'Personal Workspace'`) in `public.teams` and binds user as `'admin'` in `public.team_members`.
     - Binds user in `public.user_roles` with `app_role = 'admin'`.

2. **Invite Creation Flow (`POST /api/invites`)**:
   - Located in [`src/routes/auth.js:502-544`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L502-L544) (Admin Only).
   - Generates a 24-byte random hex token (`crypto.randomBytes(24).toString('hex')`) with a 7-day expiration.
   - Inserts into `public.invites` with `status = 'pending'` and optional `team_id`.
   - Sends email invitation via Resend (`sendInviteEmail` in [`src/routes/auth.js:20-64`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L20-L64)).

3. **Invite Acceptance Flow (`POST /api/auth/accept-invite`)**:
   - Located in [`src/routes/auth.js:547-650`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/auth.js#L547-L650).
   - Validates `invite_token`, checks for expiration and replay (`status === 'accepted'`).
   - Inserts user into `auth.users`, creates `public.user_roles` entry, and binds user into `public.team_members`.
   - **Developer Key Auto-Provisioning**:
     If `role === 'developer'`, automatically provisions a virtual API key:
     ```javascript
     const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');
     INSERT INTO developer_keys (org_id, user_id, api_key, proxy_route_id) VALUES (...)
     INSERT INTO public.model_routing_preferences (org_id, developer_key_id, enabled) VALUES (...)
     ```
   - Marks invite `status = 'accepted'` and returns a signed 7-day JWT.

4. **One-Line Installer & Local Config Generator**:
   - Located in [`frontend/src/SetupInstructionsCard.jsx:44-135`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/SetupInstructionsCard.jsx#L44-L135).
   - Renders tabbed local environment scripts incorporating the user's virtual key (`sk-sc-dev-...`):
     - **Windows CMD**: `set ANTHROPIC_BASE_URL=https://api.saascheck.software/api/proxy/anthropic-compatible` & `set ANTHROPIC_API_KEY=sk-sc-dev-...`
     - **PowerShell**: `$env:ANTHROPIC_BASE_URL = "https://..."` & `$env:ANTHROPIC_API_KEY = "sk-sc-dev-..."`
     - **Linux / macOS**: `export ANTHROPIC_BASE_URL="https://..."` & `export ANTHROPIC_API_KEY="sk-sc-dev-..."`
     - **OpenCode**: Generates config file script writing to `~/.config/opencode/config.json`.
     - **Claude Code**: Generates standard environment variable exports for native CLI discovery.
     - **Cursor**: Displays Base URL and API Key for Cursor settings.

---

### 3.2 Admin & Dashboard Data Flow

The dashboard aggregates cost, savings, and route health across infrastructure and proxy layers:

1. **Dashboard Spend Rollup (`GET /api/dashboard/rollup`)**:
   - Located in [`src/routes/proxy.js:871-944`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L871-L944) (Admin Only).
   - Checks memory cache first (`${org_id}:dashboard:rollup:${timeframe}`).
   - **Live SQL Query**:
     ```sql
     WITH 
       infra AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane1_spend FROM infra_usage WHERE org_id = $1 [timeframeClause]),
       manual AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_spend FROM manual_spend WHERE org_id = $1 [timeframeClause]),
       proxy AS (SELECT COALESCE(SUM(cost_usd), 0)::numeric as plane2_spend FROM prompt_logs WHERE org_id = $1 [timeframeClause]),
       routes AS (SELECT COUNT(*)::integer as routes_count FROM proxy_routes WHERE org_id = $1),
       teams AS (SELECT COUNT(*)::integer as teams_count FROM teams WHERE org_id = $1)
     SELECT infra.plane1_spend, manual.manual_spend, proxy.plane2_spend, routes.routes_count, teams.teams_count
     FROM infra, manual, proxy, routes, teams
     ```
   - **Spend Computation**:
     - `saas_spend = manual_spend`
     - `api_spend = plane2_spend + plane1_spend`
     - `total_spend = saas_spend + api_spend`
   - Incorporates `fetchModelRoutingSummary(org_id, null, days)` to embed routing statistics.

2. **Total Saved & Multi-Optimizer Savings Calculation (`GET /api/organization/waste-summary`)**:
   - Located in [`src/services/wasteLedgerService.js:512-611`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/wasteLedgerService.js#L512-L611) & [`src/routes/orgs.js:42-57`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/orgs.js#L42-L57).
   - **Real Verified Multi-Optimizer Savings Sources**:
     1. **Auto-Routing Savings**: `SELECT SUM(estimated_savings_usd) FROM routing_suggestions_log WHERE was_auto_routed = true`
     2. **Cache-Breakpoint Savings**: `SELECT SUM(cost_saved_usd) FROM cache_breakpoint_telemetry`
     3. **Diff-Context Savings**: `SELECT SUM(tokens_saved) FROM diff_context_telemetry` $\times \$0.000003$ ($3.00/1M token benchmark rate)
     4. **Context Compaction Savings**: `SELECT SUM(tokens_saved) FROM context_compaction_telemetry` $\times \$0.000003$
   - Computes:
     - `totalSavedUsd = autoRoutingSaved + cacheBreakpointSaved + diffContextSaved + contextCompactionSaved`
     - `actualSpendUsd = SUM(cost_usd) FROM prompt_logs`
     - `baselineSpendUsd = actualSpendUsd + totalSavedUsd`
     - `totalSavedPct = (totalSavedUsd / baselineSpendUsd) * 100`

3. **Frontend Dashboard Render**:
   - Located in [`frontend/src/Dashboard.jsx:270-605`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/Dashboard.jsx#L270-L605).
   - Displays **Total Spend**, **SaaS Spend**, **API Spend**, **Auto-Routing Savings**, and **Total Saved** cards.
   - Note: The headline "Waste Detected" audit bucket card is explicitly dormant (`{false && ...}`) at [`frontend/src/Dashboard.jsx:467`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/Dashboard.jsx#L467).

---

### 3.3 Real-Time Alerts & Notification Polling

1. **Frontend 60-Second Polling Loop**:
   - Located in [`frontend/src/App.jsx:401-420`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/App.jsx#L401-L420).
   - Executes `fetchNotifications()` on mount and sets `setInterval(fetchNotifications, 60000)` to poll `/api/alerts/notifications` every 60 seconds.

2. **Backend Single CTE Query (`GET /api/alerts/notifications`)**:
   - Located in [`src/routes/orgs.js:147-224`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/orgs.js#L147-L224).
   - Executes a single, high-performance CTE query:
     ```sql
     WITH org AS (
       SELECT name, budget_threshold_usd::numeric as budget_threshold_usd 
       FROM organizations 
       WHERE id = $1
     ),
     proxy AS (
       SELECT COALESCE(SUM(cost_usd), 0)::numeric as proxy_total 
       FROM prompt_logs 
       WHERE org_id = $1
     ),
     manual AS (
       SELECT COALESCE(SUM(cost_usd), 0)::numeric as manual_total 
       FROM manual_spend 
       WHERE org_id = $1
     )
     SELECT org.name, org.budget_threshold_usd, proxy.proxy_total, manual.manual_total
     FROM org, proxy, manual
     ```
3. **Trigger Evaluation**:
   - If `budget_threshold_usd > 0` and `(proxy_total + manual_total) > budget_threshold_usd`, appends a notification object:
     `{ id: 'budget-breach-<orgId>', type: 'budget_breach', title: 'Budget Limit Exceeded', message: '...' }`.
   - **Loop Detection Notifications Status**: The loop notification block querying `loop_resolutions` is currently commented out ([`src/routes/orgs.js:196-215`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/orgs.js#L196-L215)).

---

### 3.4 Weekly AI Cost Digest Service

- **Source**: [`src/services/weeklyDigestService.js:481-792`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/weeklyDigestService.js#L481-L792) & [`src/services/digestEmailService.js:10-80`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/digestEmailService.js#L10-L80)
- **Current Operational Status**: **Dormant / On-Demand Only** (Not attached to an active cron schedule in `backgroundJobs.js`).
- **Execution Path (If Triggered)**:
  1. `buildEvidencePacket(orgId, 5)` gathers top wasted prompt sessions from `prompt_logs` and `loop_resolutions`.
  2. Resolves platform analysis API key (DeepSeek `deepseek-chat` or OpenAI `gpt-4o`).
  3. Prompts LLM with strict JSON schema: `{"claims": [{"claim": "...", "evidence_row_ids": [...], "category_enum": "...", "confidence": 0.95}]}`.
  4. Enforces $75\%$ textual grounding assertion via `groundingCheck.js` ([`src/services/groundingCheck.js:15-80`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/groundingCheck.js#L15-L80)) to prevent hallucinated cost claims.
  5. Inserts claims into `public.weekly_insights`.
  6. Dispatches HTML email summary to organization owner via Resend (`sendWeeklyDigestEmail`).
- **Active Alternative (Daily PDF Digest)**:
  `generateDailyComparisonReport(orgId, userId)` in [`src/services/weeklyDigestService.js:684-780`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/weeklyDigestService.js#L684-L780) is actively invoked by the "Download PDF" button in the frontend Dashboard ([`frontend/src/Dashboard.jsx:86-237`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/Dashboard.jsx#L86-L237)) to produce a before/after prompt comparison PDF.

---

### 3.5 Cascading Similarity Loop Detection Engine

```
Prompt N vs Prompt N+1 -> [Suppression Filters] -> [Jaccard Similarity] --(0.75-0.90)--> [Cosine Embeddings] -> Contiguous Run (>=2 pairs) -> Loop Flagged
```

1. **Extraction & Tokenization**:
   - `extractLatestUserMessage(promptText)` in [`src/services/loopDetector.js:147-166`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/loopDetector.js#L147-L166) isolates the newest user prompt text, removing prior conversational history to prevent score inflation.
   - `tokenizePrompt(text)` splits into lowercase alphanumeric tokens $\ge 3$ characters.

2. **Deterministic Suppression Guards**:
   - **Verification Intent Rule**: If user prompt contains verification keywords (`/verify|confirm|test|check|run tests/i`) AND the prior turn's assistant completion succeeded without errors (`checkPriorTurnSuccess`), pair is suppressed (`method: 'suppressed_verification'`) ([`src/services/loopDetector.js:237-248`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/loopDetector.js#L237-L248)).
   - **Agentic Progress Rule**: If user prompt similarity is high ($\ge 0.90$) but assistant completion responses differ substantially (response Jaccard $< 0.60$), it is classified as multi-step agentic progress and suppressed ([`src/services/loopDetector.js:254-267`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/loopDetector.js#L254-L267)).

3. **Cascading Similarity Calculation**:
   - **Tier 1 (Jaccard Coefficient)**: Computes $\frac{|A \cap B|}{|A \cup B|}$.
     - If Jaccard $\ge 0.90 \implies$ High similarity pair flagged (`isHigh = true`).
     - If Jaccard $< 0.75 \implies$ Low similarity pair (`isHigh = false`).
   - **Tier 2 (Cosine Embeddings Escalation)**: If Jaccard is in borderline range $[0.75, 0.90)$, fetches 768-dim embeddings via `getEmbedding()` ([`src/services/loopDetector.js:58-141`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/loopDetector.js#L58-L141)).
     - If Cosine $\ge 0.95 \implies$ High similarity pair flagged (`isHigh = true`).

4. **Contiguous Run Threshold**:
   - In [`src/services/loopDetector.js:293-326`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/loopDetector.js#L293-L326), a loop is confirmed **only if there exists a contiguous run of $\ge 2$ consecutive high-similarity pairs** (connecting $\ge 3$ repeated prompts).

5. **Loop Detection vs Disabled UI Alert Status**:
   - **Detection Logic**: The core detection algorithm in `loopDetector.js` is fully implemented and operational.
   - **Live In-Line Proxy Hook**: Commented out in `logRequestAsync` ([`src/routes/proxy.js:2212-2259`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2212-L2259)).
   - **User-Facing Alert**: Commented out in `/api/alerts/notifications` ([`src/routes/orgs.js:196-215`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/orgs.js#L196-L215)).
   - **Verification Service**: `loopVerificationService.js` actively validates resolution prompt quality whenever `generateManualStuckResolution` is executed.

---

## 4. Dormant, Disabled & Feature-Flagged Inventory

The following table documents all features that remain in the codebase but are currently paused, commented out, or dormant:

| Component / Feature | Exact File & Line Range | Current Code Status | Technical Reason / Operational Note |
| :--- | :--- | :--- | :--- |
| **Skill Suggestions (Realtime Proxy Hook)** | [`src/routes/proxy.js:2203-2210`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2203-L2210) | Commented out (`// evaluateRealtimeSkillSuggestion(...)`) | Awaiting formal skill file validation pipeline before activating live prompt suggestions. |
| **Skill Suggestions (API Endpoint)** | [`src/routes/proxy.js:1890-1893`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L1890-L1893) | Returns hardcoded `{ suggestions: [] }` | Prevents rendering unvalidated skill recommendations in developer portal. |
| **I'm Stuck Button (API Endpoint)** | [`src/routes/proxy.js:1881-1887`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L1881-L1887) | Returns HTTP 503 (`status: "paused"`) | Paused to prevent extraneous sidecar LLM API costs while automated loop detection operates. |
| **Waste Ledger Table Query** | [`src/services/wasteLedgerService.js:504-511`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/wasteLedgerService.js#L504-L511) | Commented out; `wasteDetectedUsd = 0` | Replaced by multi-optimizer verified savings pipeline (`public.routing_suggestions_log`, etc.). |
| **Waste Detected Dashboard Card** | [`frontend/src/Dashboard.jsx:467`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/frontend/src/Dashboard.jsx#L467) | Wrapped in `{false && (...)}` | Disabled in UI in favor of verified positive impact cards (Auto-Routing Savings & Total Saved). |
| **LLMLingua-2 Compression Cron** | [`src/services/backgroundJobs.js:85`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/backgroundJobs.js#L85) | Commented out (`// setTimeout(runLLMLinguaJob, 5000)`) | Background prompt compression job disabled to eliminate background LLM API costs. |
| **Waste Ledger Batch Cron** | [`src/services/backgroundJobs.js:86`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/backgroundJobs.js#L86) | Commented out (`// setTimeout(runWasteLedgerJob, 10000)`) | Background session recomputation disabled in favor of live telemetry tables. |
| **Loop Detection Live Proxy Hook** | [`src/routes/proxy.js:2212-2259`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2212-L2259) | Commented out (`// 1. Loop Detection & loop_resolutions writing`) | In-line DB loop detection queries detached from live proxy path to maintain sub-50ms proxy latency. |
| **Loop Detection Notification Alert** | [`src/routes/orgs.js:196-215`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/orgs.js#L196-L215) | Commented out in `/api/alerts/notifications` | User-facing notification alert paused to eliminate alert fatigue until loop resolution UI is refined. |
| **Developer Suggestions Chat Trail** | [`src/routes/proxy.js:1797-1838`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L1797-L1838) | Query commented out; `row.prompt_trail = []` | Session log retrieval commented out in `GET /api/developer/suggestions` to prevent heavy N+1 prompt text scans. |
| **Weekly Digest Cron Runner** | [`src/services/weeklyDigestService.js:481`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/weeklyDigestService.js#L481) | Function defined; no cron timer attached | Not scheduled in `backgroundJobs.js`; on-demand daily PDF comparison report is used instead. |

---

## 5. Architectural Flags, Anomalies & Questions for Engineering

During this deep trace, several non-obvious design choices, potential bottlenecks, and schema mismatches were identified:

1. **`prompt_logs.cost_is_estimated` Hardcoded Flag**:
   - *Location*: [`src/routes/proxy.js:2144-2160`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L2144-L2160)
   - *Detail*: When inserting into `prompt_logs`, `cost_is_estimated` is hardcoded to `true`, even when the upstream provider returned an exact, billed token usage and cost object in the response.
   - *Question for Team*: Should `cost_is_estimated` be set to `false` when native `usage.cost` or exact tokens are returned by the upstream provider?

2. **Fixed \$0.000003/Token Rate for Diff & Compaction Savings**:
   - *Location*: [`src/services/wasteLedgerService.js:563-564`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/wasteLedgerService.js#L563-L564)
   - *Detail*: Total dollar savings from Diff-Context and Context Compaction multiply saved tokens by a hardcoded `$0.000003` ($3.00 per 1M tokens), rather than looking up the actual model's rate from `modelPricingService.js`.
   - *Question for Team*: Is this fixed benchmark rate intentional for conservative cross-model accounting, or should it multiply by `getModelRates(model).inputRate`?

3. **Semantic Cache Static 0.83 Threshold vs LLM Judge**:
   - *Location*: [`src/routes/proxy.js:122`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/routes/proxy.js#L122) & [`src/services/exactCacheService.js:432-447`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/exactCacheService.js#L432-L447)
   - *Detail*: `tryServeFromResponseCache` passes numeric `0.83` to `checkSemanticCache`, which triggers the legacy bypass path (`options.disableJudge = true`). The 3-band LLM verification judge (`verifyBorderlineCacheHit`) is completely bypassed in production proxy traffic.
   - *Question for Team*: Is the LLM Judge intentionally reserved for offline benchmarking, or should the 3-band logic ($0.75 \le similarity < 0.90$) be activated on live proxy traffic?

4. **Prompt Redaction Regex Scope**:
   - *Location*: [`src/services/weeklyDigestService.js:28-48`](file:///c:/Users/SHIVAM/Desktop/new_saascheck/src/services/weeklyDigestService.js#L28-L48)
   - *Detail*: `redactSecrets()` sanitizes standard API key headers (`sk-ant-...`, `sk-proj-...`, `ghp_...`), but is invoked synchronously inside `logRequestAsync` for prompt payloads up to 25MB.
   - *Question for Team*: On massive 100k+ token multi-file prompts, does synchronous regex redaction introduce measurable latency before DB insertion?

---

*Master Reference Document Generated for SaaSCheck Engineering. Maintained under `database/docs/full-codebase-trace.md`.*
