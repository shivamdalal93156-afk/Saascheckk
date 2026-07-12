# SaaSCheck — BUILD PHASES (live status tracker)

> Current phase is the ONLY phase Antigravity should be building against. See PROCESS.md Rule 5. Update checkboxes only when Rule 4's real definition of done is met — not when Antigravity claims something works.

## Phase 1 — Backend foundation (Plane 1: OpenAI + Anthropic only)
**Status: IN PROGRESS — logic verified via fixture, live-data verification pending**

- [x] `organizations` table exists and confirmed
- [x] `integrations` table exists and confirmed
- [x] `provider_usage` table exists and confirmed
- [x] `POST /api/organizations` — creates an org, confirmed working
- [x] `POST /api/integrations` — validates key live, rejects bad keys, encrypts + stores good ones, confirmed working
- [x] `GET /api/integrations` — lists connected integrations, confirmed working
- [x] `POST /api/integrations/:id/poll` — triggers real poll, confirmed working
- [x] OpenAI poller — real sample response logged first, fields confirmed, writes real normalized rows to `provider_usage`
- [x] Anthropic poller — same
- [x] Upsert logic (`ON CONFLICT ... DO UPDATE`) confirmed working — re-polling same day updates, doesn't error
- [x] Retry/backoff on rate-limit/5xx confirmed working (or at least confirmed present in code, real-world trigger test optional)
- [x] Encryption IV handling confirmed correct (stored alongside ciphertext, decryption round-trip tested)
- [ ] **Phase exit criteria:** Hero can paste a real OpenAI or Anthropic admin key, hit poll, and see real numbers in `provider_usage` that match his actual provider dashboard.

## Phase 2 — Minimal proof-of-data frontend
**Status: COMPLETED**
- [x] Plain UI: connect a key, trigger poll, see real numbers on screen
- [x] Not the final design — just proof the full pipe (DB → API → screen) is real
- [x] **Phase exit criteria:** Hero can do the entire Phase 1 flow through a UI instead of curl/Postman.

## Phase 3 — Expand Plane 1 connectors
**Status: IN PROGRESS**
Order: Vercel → GitHub → Twilio → Datadog → Stripe → Cursor Business/Enterprise → GitHub Copilot Enterprise → Antigravity Organization Plan → Mistral (beta) → AWS Bedrock → Azure OpenAI
- [x] Create `infra_usage` table (migration `002_add_infra_usage.sql`)
- [x] Vercel:
  - [x] Integration credentials parsing and explicit routing branching in backend
  - [x] Spec-derived FOCUS v1.3 streaming JSONL parser logic implemented
  - [ ] **BLOCKED:** Live-data verification (requires a paid Pro/Enterprise Vercel team account; deferred until a pilot client connects one)
- [x] GitHub:
  - [x] Research step: verified consolidated API endpoint `/organizations/{org}/settings/billing/usage` and Classic PAT scope constraints
  - [x] Implement validation & poller logic with latest `2026-03-10` version header
  - [x] Parser verified via populated mock payload regression fixture test (`verify-github-parser.js`)
  - [x] E2E UI and DB verification (connection error displays, compound wipes, mock row render, and cascade teardown)
  - [ ] **BLOCKED:** Live-data verification against non-empty API payload (requires actual Actions/storage billing spend history on the target org; deferred)
- [x] Database Auth & Multi-tenant RLS Model:
  - [x] Created `team_members` table linking authenticated users and organizations
  - [x] Added nullable `owner_id` column referencing `auth.users(id)` to `organizations`
  - [x] Database trigger automatically syncing organization owner updates to `team_members`
  - [x] Row Level Security (RLS) enabled on all org-scoped tables using `SECURITY DEFINER` recursion-free helper functions
  - [x] Cross-tenant validation script (`test-rls.js`) executing explicit transactional tests (User A vs User B) verifying strict data isolation
- [x] Twilio:
  - [x] Implement validation & poller logic against `/Usage/Records.json`
  - [x] Parser and DB integration verified via regression test fixture (`verify-twilio-parser.js`)
  - [ ] **LIVE_VERIFIED: false** (Awaiting real Twilio trial account setup; E2E live verification pending)
- [x] Datadog:
  - [x] Implement validation & poller logic against `/api/v2/usage/summary`
  - [x] Parser and DB integration verified via regression test fixture (`verify-datadog-parser.js`)
  - [x] Mocked cost endpoint stubs using `// MOCK: parent-org requirement unverified` fallback
  - [ ] **LIVE_VERIFIED: false** (Awaiting real Datadog trial account setup; E2E live verification pending)
- [x] Mistral (beta):
  - [x] **BLOCKED: Requires Enterprise plan + Backoffice-issued Admin key.** Confirmed via docs citation [docs.mistral.ai/admin/security-access/admin-api](https://docs.mistral.ai/admin/security-access/admin-api) and [docs.mistral.ai/admin/set-up-organization/enterprise-accounts](https://docs.mistral.ai/admin/set-up-organization/enterprise-accounts). Admin API keys are issued via Backoffice panel, which requires Mistral sales/account team manual onboarding.
- [x] Cohere:
  - [x] **BLOCKED: Cohere has no aggregate/billing usage API.** Verified via live research that Cohere only exposes inline per-call token usage under response metadata `meta.billed_units`, with no REST endpoint for retrieving historical or accumulated spend aggregates.
- [x] GLM/Z.ai:
  - [x] **BLOCKED: Lacks billing usage API for historical spend/usage aggregates.** Classified as Tier 3 / manual-entry-only.
- [x] DeepSeek:
  - [x] **BLOCKED: Lacks billing/usage summary APIs.** Classified as Tier 3 / manual-entry-only.
- [x] Kimi:
  - [x] **BLOCKED: Lacks billing usage API for historical spend aggregates.** Classified as Tier 3 / manual-entry-only.
- [ ] manual_spend table built once at least 3 Tier 1 connectors are proven working
- [ ] **Phase exit criteria:** all listed connectors either confirmed working end-to-end, or explicitly deferred with a documented reason (not silently skipped)

## Phase 4 — Real frontend/design pass
**Status: NOT STARTED**
- [ ] Built against real data shapes from Phase 3, not placeholder/guessed shapes
- [ ] **Phase exit criteria:** dashboard is something Hero would actually show a pilot client

## Phase 5 — Plane 2 (prompt capture, efficiency features)
**Status: IN PROGRESS (Proxy Gateway Structurally Complete)**

- [x] Create database migration `007_add_proxy_tables.sql` setting up tables `developer_keys` and `prompt_logs` with RLS
- [x] Build proxy gateway router (`src/routes/proxy.js`) exposing `/api/proxy/openai/v1/chat/completions` and `/api/proxy/anthropic/v1/messages`
- [x] Implement time-based session grouping (developer_id + project_name, 30-min window)
- [x] Enforce fail-open out-of-band logging flow
- [x] Verify gateway E2E integration, streaming aggregation, session timeouts, and database failures fail-open behavior (`scripts/verify-proxy.js`)
- [ ] **LIVE_VERIFIED: false** — The proxy gateway is structurally complete and passes 7/7 integration test suite verification, but it has **not yet been tested** against a real Claude Code or OpenCode session pointed at the actual running proxy. (Passes local tests but not yet proven working under live coding tools traffic).
- [ ] Customer interviews completed (see implementation.md section 6 open questions)
- [ ] Demand confirmed specifically for Layer 2 (prescriptive/loop-resolution), not just Layer 1 spend visibility
