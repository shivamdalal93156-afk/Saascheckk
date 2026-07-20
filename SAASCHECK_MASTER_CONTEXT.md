]# SaaSCheck — Master Context (paste this into every new chat before asking for code)

> This file is the single source of truth. If any new AI response contradicts this file, STOP and flag it — do not let it silently override this doc.

---

## 1. Product Vision

SaaSCheck = AI spend visibility + efficiency platform for 10–50 person agencies/startups using AI APIs as core infra.

Two planes, kept architecturally separate:

- **Plane 1 — Spend Visibility**: read-only admin-key polling of a provider's own billing/usage API. Zero code change for client. Shows what's being spent.
- **Plane 2 — Efficiency Insight**: a proxy gateway that intercepts a developer's AI-tool traffic (Claude Code, OpenCode, etc.), capturing prompts/completions/token counts directly. Basis for loop detection, waste scoring, and reporting.

**Trust ladder**: free zero-code spend dashboard (Plane 1) → paid tiers unlock efficiency features (Plane 2).

**Target market**: US, UK, Australia only. Indian SMBs explicitly excluded (pricing constraints).

**Founder role**: Hitender — growth/marketing/cold outreach. Brother — technical build. Hitender has junior/Node.js-level backend skill, building via Antigravity (AI IDE) using generated prompts.

---

## 2. Stack

Node.js/Express · Supabase (Postgres) · React/Tailwind · Railway · Vercel · Stripe · Resend · pgvector (for clustering, planned) · Python microservice (planned, for LLMLingua-2) · LiteLLM previously evaluated as proxy engine (MIT-licensed, safe vs Orq.ai which has ToS sublicensing restrictions).

---

## 3. Plane 1 — Spend Visibility (confirmed provider tiers)

**Tier 1 (real usage/cost API — build these first):**
- OpenAI — Admin API (usage/cost), but Admin key is billing-only, cannot do inference.
- Anthropic — Admin/Usage/Cost/Rate-Limits/Analytics API, but Admin/Enterprise-analytics key is billing-only, cannot do inference (`/v1/messages` not in its "works with" table — confirmed via platform.claude.com/docs/en/manage-claude/admin-api-keys).
- GitHub — `GET /organizations/{org}/settings/billing/usage`, fine-grained PAT with Administration:read, no Enterprise requirement.
- Twilio — `GET /Usage/Records`, plain Account SID + Auth Token, no special plan. Easiest connector.
- Datadog — `/api/v2/historical_cost`, `/estimated_cost`, `/usage_summary`, gated by `usage_read`/`billing_read` permission scopes, not plan tier. Caveat: cost endpoints "only accessible for parent-level organizations" — verify what this means for a single-org account before shipping.
- Mistral — **re-opened, not confirmed blocked.** Docs show an Admin API (org/workspace mgmt, billing/usage queries) gated by Admin-role key, not Enterprise plan. Needs a real Admin key test — not yet done.

**Tier 3 (balance-only, no real usage API — derived/estimated spend only):**
- DeepSeek — `GET /user/balance` only.
- Kimi/Moonshot — balance-check + console billing page only, no programmatic usage history.
- **Method**: poll balance daily, `spend = balance_yesterday − balance_today`. This is an approximation, not a real bill — must be labeled `estimated` in UI. Breaks if user tops up mid-period (no top-up event API) or if non-API charges share the same balance.

**Unresolved:**
- GLM/Z.ai — only a balance/billing console with next-day-delayed records, no confirmed usage-history API. Needs live probing.
- Vercel — billing API confirmed **blocked on Hobby plan**, only Pro/Enterprise. No workaround.

**Key finding (CRITICAL, confirmed via real docs, not assumption):**
Admin/billing keys ≠ inference keys, for both OpenAI and Anthropic. Quote (OpenAI): *"Admin API keys cannot be used for non-administration endpoints."* Anthropic's admin/analytics key "works with" table does not list `/v1/messages` either.
→ **Every provider needs a separate, distinct, encrypted `inference_api_key` stored apart from the admin/cost-polling key**, used only for Plane 2 / suggestion generation. This must be a new column (nullable) or a small separate table — confirm actual shape of `integrations` table before implementing (see Open Issues).

**Anthropic org-type branching (must be in onboarding UI):**
- Console org → any admin-role member creates `sk-ant-admin01-...`, no scope picker.
- Enterprise org (client now on this plan) → only the **primary owner** creates `sk-ant-api01-...` and must explicitly select `read:analytics` at creation time, or cost/usage calls 403.
- Onboarding flow must branch by org type; Console instructions will not work for an Enterprise client.

---

## 4. Plane 2 — Proxy Gateway (efficiency capture)

**Core mechanism**: Plane 2 is gated by the *tool*, not the provider. Any tool that exposes a redirectable base URL (env var, config, or settings UI) can be proxied — terminal or GUI, doesn't matter. Confirmed: Claude Code supports `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` (code.claude.com/docs/en/env-vars).

**Gotchas to respect:**
- Claude Code reads `ANTHROPIC_BASE_URL` once at process start — not live. Toggling on/off in your UX requires forcing a process restart, or it silently keeps hitting the old endpoint.
- A GUI app launched outside a terminal may not inherit a shell-exported env var.
- DeepSeek, Kimi, GLM are all OpenAI-compatible endpoints (trivial to redirect). GLM is *also* Anthropic-compatible (works via the same `ANTHROPIC_BASE_URL` trick).

**Architecture (approved, generalized proxy — do not hardcode a provider list):**
- Two compatibility modes, not two hardcoded providers:
  - `/proxy/openai-compatible/*` → forwards to a configurable `upstream_base_url`.
  - `/proxy/anthropic-compatible/*` → forwards to a configurable `upstream_base_url`.
- **`proxy_routes` is its OWN table, separate from `integrations`.** Do NOT reuse `integrations` for this — `integrations` has `UNIQUE(org_id, provider)` for Plane 1 admin-key polling, and a client using both Plane 1 (e.g. OpenAI spend tracking) and Plane 2 (e.g. OpenAI proxy routing) for the same provider would collide on that constraint. This was a real caught bug, not a style choice.

```sql
proxy_routes(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  upstream_base_url TEXT NOT NULL,
  encrypted_upstream_api_key TEXT NOT NULL,
  compatibility_mode TEXT NOT NULL CHECK (compatibility_mode IN ('openai-compatible','anthropic-compatible')),
  created_at TIMESTAMPTZ DEFAULT now()
)
```
`developer_keys.proxy_route_id` → references `proxy_routes.id` (NOT `integrations.id`).

**Security rule (confirmed fix applied):** `POST /api/proxy-routes` must return only the generated virtual key (`sk-sc-dev-...`) + route metadata. It must NEVER echo back the plaintext `upstream_api_key` the client just submitted, even though it's in memory at that point.

---

## 5. Suggestion Generator / Loop Resolution

- Uses **one platform-owned key**: `SAASCHECK_ANALYSIS_API_KEY` (DeepSeek), paid by SaaSCheck as its own COGS — never the client's own key. This was a real bug that got caught and fixed (it was previously pulling the client's integration key).
- No provider branching — always calls DeepSeek's chat completions endpoint, one model, one code path.
- **Fail-open, always**: if `SAASCHECK_ANALYSIS_API_KEY` is missing/unset, or the inference key for a provider is missing, flag the loop, log it, set status `failed_to_resolve` — never crash, never silently skip logging.
- Defensive parsing required: strip ```` ```json ```` fences before parsing model output; on parse failure/timeout, leave loop flagged-without-suggestion rather than crashing (reuse whatever fence-stripping pattern proxy.js already has).

### 5.1 Loop detection pipeline — RESOLVED (was Open Issue #1, now final)

**Capture**: Langfuse (open-source, MIT-licensed, self-hostable, now part of ClickHouse — not Microsoft) captures full raw session (prompts/responses/tool calls/timestamps) losslessly. This is capture/tracing only, not compression — do not conflate with LLMLingua.

**Detection — cascading, not single-method**:
1. Jaccard similarity on **raw, uncompressed** consecutive-prompt text within a session window. Free, instant. This is the primary/default signal.
2. Only if Jaccard is borderline (inconclusive), escalate to cosine similarity on embeddings — also on raw text, never on LLMLingua-compressed text (embeddings already do their own semantic compression; pre-compressing with LLMLingua first is redundant and adds a lossy step for no benefit).
3. LLMLingua-2 compression is used ONLY for Feature 1 (waste/compressibility score) — a completely separate pipeline from loop detection. Never chain compression into the similarity/loop pipeline.

**Loop confirmation is rule-based (math), not LLM judgment.** The LLM is invoked only AFTER a loop is confirmed by the Jaccard/cosine threshold — its job is narrow: summarize the session + propose one better next-prompt. One call, structured JSON output.

**Hallucination control — mechanical grounding check, not self-verification.** Do not have the same model "test"/review its own output — this is weak (rubber-stamping). Instead:
- System prompt hard-constrains: only use facts present in the provided session, never introduce new specifics.
- A mechanical (non-LLM) grounding check verifies every entity/keyword in the suggested prompt actually appears in the source session text. If a new unverified fact appears, discard the suggestion and fall back to generic advice — don't show it.
- Fail-open on any parse/grounding failure — loop stays flagged without a suggestion (per existing rule).

**Delivery — both modes, not either/or, with DIFFERENT gating logic per mode:**

- **Daily/weekly batch** → system must detect the loop itself with no human signal. Keep the full cascading Jaccard→embedding gate as the confirmation mechanism before any LLM call. Aggregate patterns, founder/manager facing.

- **On-demand "I'm stuck" button** → the button click IS the confirmation signal. Do NOT re-run the Jaccard/embedding gate to decide whether to help — a developer who clicks it but whose prompts don't textually/semantically cross the threshold would get nothing, defeating the feature. Instead:
  1. Send the full raw session context straight to the LLM, no automatic gate.
  2. The similarity score can still be computed and passed to the LLM as *contextual hint* (e.g. "these 3 prompts were 85% similar"), but it is not a gate — just extra signal.
  3. Because this path is user-triggered (naturally lower volume than the always-on batch job), it can afford more than one call: generate **2 candidate next-prompts** (slight variation), mechanical-grounding-check both, show whichever grounds more cleanly. If both fail grounding, fall back to a generic checklist-style suggestion rather than inventing specifics.
  4. Never claim "the best prompt" in UI copy — a single/double LLM pass cannot guarantee optimality. Use language like "a stronger next prompt based on what's been tried" / "suggested next step." This manages expectation honestly and limits damage if a suggestion is imperfect.
  5. Same mandatory grounding check + fail-open rule as the batch path applies here too.

### 5.2 Session state-graph — additive signal alongside raw text (NOT a replacement)

**Problem this solves**: an LLM reading a long raw session transcript can misjudge the timeline — treating a superseded decision as still current, because state is only *implicit* in raw text and the model has to infer/guess it. This is a real, known failure mode (this exact problem caused the original 4-chat mess this project already went through — old decisions got confused with new ones).

**Fix — both raw text AND a state-graph together, not one replacing the other:**
- Maintain a lightweight, incrementally-updated state-graph per session/project alongside the raw capture (Langfuse). Each node = a decision/attempt/outcome, tagged explicitly: `status: current` or `status: superseded, replaced_by: <node>`.
- Update happens incrementally as each new prompt/response comes in — cheap rule-based check first (supersession-signal phrases like "instead," "no wait," "scrap that," "actually do X"); escalate to a small classifier call only when the rule-based check is ambiguous. Same cascading-cost philosophy as loop detection (cheap first, expensive only when needed).
- This does not remove the LLM from reading raw text — it narrows the LLM's guesswork. Small focused judgments ("does this message supersede a prior one, yes/no") are more reliable than asking one LLM call to infer an entire timeline from a long raw transcript in one pass.
- At button-click or report-generation time: feed the LLM BOTH the compact state-graph (what's current/superseded — removes ambiguity about the timeline) AND the raw session text (full detail/reference, still the ground truth for content). Graph lowers what the LLM has to *assume*; raw text stays as the source of actual detail. Neither is dropped.
- Scope note: this is a session/decision state-graph (timeline tracking), not a code-structure graph. Building a code-navigation graph (à la Repomix/CodeGraph/repo-graph — a real, mature open-source category) is out of scope for SaaSCheck; that problem belongs to the developer's own coding tool, not to a spend/efficiency analytics platform.

### 5.3 Context sharing — candidate feature, validate before building

**Idea**: reuse the capture + state-graph + summarization pipeline (already being built for loop resolution) to let a developer export/share a distilled "what's been done, what's decided, current blocker" context — so a new session, a different tool, or a teammate doesn't require re-explaining everything from scratch, saving tokens and time.

**Why it's low incremental cost**: not new infrastructure — reuses capture (Langfuse), the state-graph (5.2), and the summarization LLM call already planned for loop resolution. Mostly an export/share UI layer on top of what's already being built.

**Two things to resolve before building, not after:**
1. **Validate-first**: currently a guess, not a confirmed customer need — no client has asked for it yet. Follow the same validate-first principle already established for this project (ship, get signal, then build) rather than building speculatively.
2. **Scope boundary check**: this feature nudges toward *preventing* future token waste (by avoiding re-explanation), which is close to the "prevention layer" this project already explicitly deferred (see product vision: three layers, prevention deferred). Keep it scoped as "distilled summary export of what already happened" (efficiency insight — in scope) rather than "actively improving future prompts" (prevention — deferred), to avoid quietly expanding scope.

---

## 6. Reporting Features (product layer — what client actually pays for)

Three distinct signals, not one blended "you wasted tokens" metric:

1. **Compressibility / waste score** — diagnostic only, via LLMLingua-2 (Python microservice, FastAPI, CPU-only, self-hosted, ~$20–40/mo). Runs offline/async on logged prompts. **Never rewrites/substitutes what's actually sent to the client's LLM** — suggestion only, shown as a diff + estimated $ savings. This avoids ever breaking a live output.
2. **Stuck-in-a-loop detection** — session-pattern problem, not a compression problem. Algorithm resolved — see §5.1 (cascading Jaccard→embeddings) and §5.2 (state-graph as additive signal).
3. **Cross-employee same-work/different-spend comparison** — embed + cluster prompts by task similarity (pgvector), then compare token spend **within a cluster only, never raw totals across employees** (a harder ticket ≠ wasted tokens). **Ship v1 as "surfaced patterns for a human to interpret," not an automated ranking/verdict** — an automated wrong verdict here creates a real HR/trust problem for the client and can lose the account.

Delivery model: batch job (daily cron) + on-demand "run report now" endpoint + weekly digest to founder/manager. Nothing here touches the live request path.

Rough cost at early-stage volume: **$60–170/month total** (LLMLingua VM + embeddings + occasional Haiku-tier classifier calls). Not yet validated against real traffic — recalculate once real usage data exists.

---

## 7. Already-fixed bugs (do not reintroduce)

1. JWT_SECRET — no hardcoded fallback anywhere (`auth.js`, middleware). Must throw at startup if unset, same pattern as `db.js`/`encrypt.js`.
2. Mock-bypass backdoors (`if (token.startsWith('mock-')) return valid:true`) removed from `vercel.js`, `datadog.js`, `twilio.js` live validators. Any mock-testing capability must live behind `NODE_ENV === 'test'`, never in the real `validateXKey` functions.
3. Hardcoded pricing fallbacks (`proxy.js calculateCost`, `datadog.js`) are not real billed data — must carry an explicit `cost_is_estimated: true` flag on `prompt_logs`/`infra_usage` rows, surfaced wherever cost is shown. Don't remove the estimate, just don't present it as real.
4. Docs (`DATABASE_SCHEMA.md`, `features.md`) must reflect actual shipped schema/features with real checkboxes, not prose claims.

---

## 8. Non-negotiable process rules (apply to every future chat/dev session)

- **Never accept a "documentation quote" without a real, checkable URL.** This exact failure happened twice in this project already (fabricated/garbage-sourced Anthropic doc quotes). If a citation can't be verified, say "capability confirmed via X but no exact quote found" instead of inventing one.
- **Never assume a DB table's shape — check it.** The `integrations` per-org vs per-org-per-provider assumption caused a real caught bug.
- Architecture changes (new tables, new auth flows, changed routing) = write a plan, stop for human review, before migrating or deploying. Bug fixes to already-approved behavior can proceed directly.
- Mocked/automated test passing is **not** the finish line. Always confirm real, non-mocked, end-to-end behavior before calling something done (see Open Issue #3 below).