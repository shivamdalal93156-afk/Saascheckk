# SaaSCheck — REAL STATE (Single Source of Truth)

This file tracks the real, actual implementation state of every connector and gateway in the codebase. Do not assume or guess; update only after code changes are complete and tests have run.

---

## 1. Plane 1 Connectors (Aggregate Spend & Pollers)

| Connector | Status | LIVE_VERIFIED | Notes |
|---|---|---|---|
| **OpenAI** | Completed | **unverified** | Logic works; has not been tested against a real OpenAI Admin Key post-bypass-removal. |
| **Anthropic** | Completed | **unverified** | Logic works; has not been tested against a real Anthropic Admin Key post-bypass-removal. |
| **Vercel** | Completed | **false** | Spec-derived parser built. Blocked: requires a paid Pro/Enterprise team to fetch real billable usage data. |
| **GitHub** | Completed | **false** | Consolidated billing API parser built. Blocked: requires real repository billable spend history on the target org. |
| **Twilio** | Completed | **false** | Usage records sync poller built. Awaiting E2E live key verification. |
| **Datadog** | Completed | **false** | Usage summary parser built. Awaiting E2E live key verification. |
| **Mistral** | **Blocked** | — | Requires Mistral Enterprise plan + Backoffice-issued Admin API key. |
| **Cohere** | **Blocked** | — | Cohere lacks aggregate/billing usage APIs (only per-call billed units exist). |
| **GLM / Z.ai** | **Blocked** | — | Lacks aggregate usage API. Handled via Tier 3 manual spend table. |
| **DeepSeek** | **Blocked** | — | Lacks aggregate usage API. Handled via Tier 3 manual spend table. |
| **Kimi** | **Blocked** | — | Lacks aggregate usage API. Handled via Tier 3 manual spend table. |

---

## 2. Plane 2 Proxy Gateway (Prompt Capture & Efficiency)

* **Proxy Router**: `src/routes/proxy.js`
* **Test Suite**: `scripts/verify-proxy.js`
* **Endpoints**: 
  - `POST /api/proxy/openai/v1/chat/completions` (OpenAI format, streaming & non-streaming)
  - `POST /api/proxy/anthropic/v1/messages` (Anthropic format, streaming & non-streaming)
* **Status**: **Structurally Complete**
* **Verification Status**:
  - [x] **7/7 local integration tests passing** for both endpoints and both streaming modes.
  - [x] **Fail-Open Logging Verified**: Requests pass through successfully to upstream even if the database logging operation crashes or throws an exception.
  - [x] **Session Grouping Verified**: Prompts within a 30-minute window for the same developer and project are grouped into the same session ID; inactive sessions (> 30 mins) expire and spawn a new session ID.
  - [ ] **LIVE_VERIFIED: false** — The proxy gateway passes local test suites but **has not yet been tested** against a real Claude Code or OpenCode session pointed at the actual running proxy. Do not treat "tests passed" as proven live compatibility.

---

## 3. Database & Auth State

* **Active Tables**: `organizations`, `team_members`, `integrations`, `provider_usage`, `infra_usage`, `manual_spend`, `developer_keys`, `prompt_logs`, `schema_migrations`.
* **RLS Policies**: Enabled on all tenant-scoped tables to enforce multi-tenant isolation, verified using `scripts/test-rls.js`.
