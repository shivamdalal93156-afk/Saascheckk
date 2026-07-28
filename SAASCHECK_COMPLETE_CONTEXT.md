# SaaSCheck — COMPLETE PROJECT CONTEXT (paste this whole file first, before anything else, in any new chat)

This single file supersedes and consolidates MASTER_CONTEXT.md, OPEN_ISSUES.md, the waste-architecture addendum, and the final-status doc. If anything here conflicts with an older separate doc, THIS file wins — it's the most recent and complete state. Read this fully before writing or discussing any code.

---

# PART 1 — PRODUCT & HISTORY

## 1.1 Origin
Project started across 4 parallel, uncoordinated AI chats that produced contradictory code/architecture. Consolidated into a single-source-of-truth doc discipline since then — never run parallel uncoordinated chats on this project again. One thread per feature/phase, always paste this file first.

## 1.2 Product vision
SaaSCheck = AI spend visibility + efficiency platform for 10–50 person agencies/startups using AI APIs as core infra.

Two planes, kept architecturally separate:
- **Plane 1 — Spend Visibility**: read-only admin-key polling of a provider's own billing/usage API. Zero code change for client. Shows what's being spent.
- **Plane 2 — Efficiency Insight**: a proxy gateway that intercepts a developer's AI-tool traffic (Claude Code, OpenCode, etc.), capturing prompts/completions/token counts directly. Basis for loop detection, waste scoring, and reporting.

Trust ladder: free zero-code spend dashboard (Plane 1) → paid tiers unlock efficiency features (Plane 2).

Target market: US, UK, Australia (Indian SMBs excluded, pricing constraints). Founder: Hitender (growth/marketing). Brother: technical build, junior/Node.js-level, building via Antigravity (AI IDE).

**Known addressable-market ceiling (confirmed via code audit):** Plane 2 waste/loop tracking only works for developer tools that let ALL agent execution (not just chat) be redirected to a custom base URL. Confirmed working: Claude Code, opencode-style CLI agents. Confirmed NOT working: Antigravity (no custom-endpoint hook at all), Cursor (override exists but excludes Composer/Tab/inline-edit — the actual agent traffic). Any client using a raw provider key outside the proxy is invisible by definition. This caps the addressable market until/unless these tools add full endpoint override — factor this into go-to-market and pricing/positioning honesty.

## 1.3 Stack
Node.js/Express · Supabase (Postgres) · React/Tailwind · Railway · Vercel · Stripe (not yet implemented) · Resend · pgvector (planned, not built) · Python microservice for LLMLingua-2 (built, see Part 4).

---

# PART 2 — PLANE 1 (Spend Visibility) — provider tiers

**Tier 1 (real usage/cost API):**
- OpenAI — Admin API, billing-only (cannot do inference with this key).
- Anthropic — Admin/Usage/Cost API, billing-only. Org-type branching required in onboarding: Console org (any admin creates `sk-ant-admin01-...`) vs Enterprise org (only primary owner creates `sk-ant-api01-...`, must select `read:analytics` scope at creation or calls 403).
- GitHub — fine-grained PAT, Administration:read, no Enterprise requirement.
- Twilio — Account SID + Auth Token, easiest connector.
- Datadog — gated by `usage_read`/`billing_read` scopes; caveat "only accessible for parent-level organizations" — verify for single-org accounts before shipping.
- Mistral — Admin API exists per docs but **never tested with a real key** (currently stubbed, `validateMistralKey` returns plan-blocked error). Still open.

**Tier 3 (balance-only, estimated spend):**
- DeepSeek — `GET /user/balance` only; `spend = balance_yesterday − balance_today` approximation, must be labeled `estimated`.
- Kimi/Moonshot — balance-check only.

**Unresolved:**
- GLM/Z.ai — only manual-log dropdown exists, no real usage-history API confirmed, needs live probing.
- Vercel — billing API blocked on Hobby plan, Pro/Enterprise only, no workaround.

**Critical rule:** Admin/billing keys ≠ inference keys for OpenAI and Anthropic both. Every provider needs a separate, distinct, encrypted `inference_api_key` for Plane 2, apart from the admin/cost-polling key.

---

# PART 3 — PLANE 2 (Proxy Gateway)

## 3.1 Architecture
Gated by the *tool*, not the provider — any tool with a redirectable base URL can be proxied. Confirmed: Claude Code supports `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`.

Gotchas: Claude Code reads `ANTHROPIC_BASE_URL` once at process start (not live — toggling requires a restart). GUI apps outside a terminal may not inherit shell env vars. DeepSeek/Kimi/GLM are OpenAI-compatible; GLM is also Anthropic-compatible.

Two generalized compatibility modes, never hardcode a provider list:
- `/proxy/openai-compatible/*` → forwards to configurable `upstream_base_url`
- `/proxy/anthropic-compatible/*` → forwards to configurable `upstream_base_url`

`proxy_routes` is its own table, separate from `integrations` (avoids a real caught `UNIQUE(org_id, provider)` collision bug).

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
`developer_keys.proxy_route_id` → references `proxy_routes.id`.

Security rule: `POST /api/proxy-routes` must return only the generated virtual key + route metadata — NEVER echo back the plaintext `upstream_api_key`.

## 3.2 CRITICAL INCIDENT — proxy endpoints were deleted and have just been restored

`/proxy/openai-compatible/*` and `/proxy/anthropic-compatible/*`, plus their helper functions (`logRequestAsync`, `getOrCreateSession`, `formatPromptText`), were **accidentally deleted** in a past commit (`2d4548f`, an auth/RBAC restructure that overwrote the bottom half of `proxy.js`). This was not caught for a long stretch of the project.

**This means: every "live test" run in this project up to the point of discovery bypassed the actual proxy-forward path entirely** — tests either used a global mock-fetch intercept, or queried dashboard/reporting endpoints against directly-seeded DB rows. No real out-of-band traffic was ever forwarded through the live path before this was caught.

Two more critical bugs were found and fixed during restoration:
1. **Loop detection was silently disabled on real traffic**: `detectLoop()` is `async`, but was called without `await` in `logRequestAsync` — `detection.isLoop` was always reading off a Promise object (always falsy). Fixed to `await detectLoop(...)`.
2. **LLMLingua processor queried a non-existent column** (`prompt_preview` instead of the real `prompt_text`) — would have crashed the batch job the first time it ran on restored real traffic. Fixed.
3. **Anthropic cache-cost under-counting**: Anthropic's `input_tokens` in the response usage object ALREADY EXCLUDES cached tokens (both `cache_read_input_tokens` and `cache_creation_input_tokens` are separate, not double-subtracted). The code was subtracting `cache_read_input_tokens` from `input_tokens` again, under-counting real cost for cached Anthropic requests. Fixed: `uncachedInput = provider === 'anthropic' ? inputTokens : Math.max(0, inputTokens - cacheReadTokens)`.

**Current verification status:** Cost-calculation formula has been verified correct via a MOCK Anthropic server (exact manual re-derivation matched the computed output — formula-correctness is proven). Budget-enforcement (see 3.3) passed a live 3-case test with real HTTP status codes, through the restored real proxy-forward path (not DB-seeded) for the first time in this project. **Gap still open: no real `ANTHROPIC_API_KEY` has ever been used — the mock-server test proves the math logic is right, but has NOT confirmed that the real live Anthropic API actually returns this exact usage shape, or that our real request format is accepted by Anthropic.** This is a known, explicitly-flagged gap, not an oversight — decide whether to close it (get a small test-credit Anthropic key) before or after further build, per your own call.

## 3.3 Budget enforcement (just built)
- `organizations.enforcement_mode` column: `'alert_only'` (default) | `'block'`.
- Toggle in Budget & Alerts tab UI.
- If `enforcement_mode = 'block'` and current spend exceeds `budget_threshold_usd`, the proxy rejects the request with HTTP 429 before forwarding upstream. If `'alert_only'`, behavior is unchanged (alert only, request still forwarded).
- Verified live: under-threshold passes, over-threshold+block=429, over-threshold+alert_only=200 — all three with real HTTP codes through the restored proxy path.

---

# PART 4 — Suggestion Generator / Loop Resolution / LLMLingua

## 4.1 Suggestion generator rules
- Uses ONE platform-owned key: `SAASCHECK_ANALYSIS_API_KEY` (DeepSeek), paid by SaaSCheck as its own COGS — NEVER the client's own key, for any AI-analysis step (this includes the new verification step in 4.4 below — corrected, see that section).
- No provider branching — always DeepSeek, one model, one code path.
- Fail-open always: if the analysis key or inference key is missing, flag the loop, log it, set status `failed_to_resolve` — never crash, never silently skip logging.
- Defensive parsing: strip ```` ```json ```` fences before parsing; on parse failure/timeout, leave loop flagged-without-suggestion.

## 4.2 Loop detection pipeline (algorithm, resolved, do not re-litigate)
Capture: Langfuse (MIT-licensed, self-hostable) captures full raw session losslessly — capture/tracing only, not compression.

Detection — cascading, not single-method:
1. Jaccard similarity on raw, uncompressed consecutive-prompt text. Free, instant, primary/default signal.
2. Only if borderline, escalate to cosine similarity on embeddings (also on raw text, never on compressed text).
3. LLMLingua-2 compression is used ONLY for the compressibility/waste score (Part 6), never chained into loop detection.

Loop confirmation is rule-based (math), not LLM judgment. LLM invoked only AFTER a loop is confirmed — narrow job: summarize + propose one better next-prompt, one call, structured JSON.

**Hallucination control — mechanical grounding check (not self-verification):** system prompt hard-constrains facts to the session only; a mechanical (non-LLM) grounding check verifies every entity/keyword in the suggested prompt actually appears in the source session text. Discard + fall back to generic advice if ungrounded. Fail-open on any parse/grounding failure.

**Delivery — two modes, different gating:**
- **Daily/weekly batch**: system detects the loop itself, no human signal, full cascading gate before any LLM call. Founder/manager-facing aggregate.
- **On-demand "I'm stuck" button**: the click IS the confirmation, no re-gating. Send full raw session straight to LLM (similarity score passed as contextual hint only, not a gate). Generate 2 candidate next-prompts, grounding-check both, show whichever grounds cleaner; if both fail, fall back to generic checklist advice. Never claim "the best prompt" — use "a stronger next prompt based on what's been tried."

## 4.3 Session state-graph (§ — additive signal, this IS the "context file" that prevents hallucination on the input side)
Problem solved: an LLM reading a long raw transcript can misjudge the timeline (treat a superseded decision as current) since state is only implicit in raw text.

Fix: maintain a lightweight, incrementally-updated state-graph per session, each node tagged `status: current` or `status: superseded, replaced_by: <node>`. Cheap rule-based supersession-phrase check first ("instead," "no wait," "scrap that"); escalate to a small classifier only when ambiguous.

At generation time, feed the LLM BOTH the compact state-graph (removes timeline ambiguity) AND the raw session text (detail/ground truth) — neither replaces the other. **This is the mechanism that answers "how do we stop the AI from hallucinating when reading raw chat" — it's complementary to, not a replacement for, the mechanical grounding check on the output side. State-graph = clean input. Grounding check = verified output. Both are required together.**

## 4.4 Prompt-optimization verification loop (finalized, corrected — read carefully, this was corrected once already)
Applies ONLY to the batch/daily-report path (not the on-demand button):
1. Jaccard+embeddings confirm a loop (as in 4.2).
2. Platform's own AI (DeepSeek key) crafts a candidate "single better prompt" that should resolve it in one shot instead of looping.
3. **Test-apply that candidate prompt using the PLATFORM'S OWN KEY (DeepSeek primarily; Kimi considered as an alternate, similar benchmark-to-price ratio) — NEVER the client's own inference key.** Check if it produces an equivalent result to the session's actual eventual resolution, in one shot.
   - Rationale: DeepSeek benchmarks lower than industry-standard models (Claude/OpenAI/Kimi). If DeepSeek can one-shot it, it will most likely also work on the client's presumably equal-or-better model. This is a heuristic proxy, not a strict cross-model guarantee — stated honestly as such.
   - Future (not now): integrate and test against each specific provider's actual API for higher confidence, if the heuristic proves insufficient with real data.
4. Only shown to the developer if verified as working — unverified candidates discarded, not shown.
5. Only possible for sessions that eventually resolved (need a ground-truth outcome to compare against) — sessions that stayed stuck with no resolution get no verified suggestion (fall back to nothing, or a generic tip).
6. The on-demand "I'm stuck" button stays unverified/directional, no guarantee, lower token cost, real-time — this validation step does not apply there.
7. Key-usage: BOTH the suggestion-crafting call and the verification test-call use the platform's own key. The client's inference key is never touched for either step. (This was corrected mid-project after an earlier draft mistakenly said the client's key would be used for verification — that was wrong and has been fixed in this doc.)

## 4.5 Context-sharing (candidate feature, validate before building)
Idea: reuse capture+state-graph+summarization to let a developer export a distilled "what's been done/decided/blocked" context, saving re-explanation tokens. Low incremental cost (reuses existing infra). Two things to resolve before building: (1) validate real customer demand first, no client has asked yet; (2) scope-boundary check — keep as "distilled summary export of what happened" (in scope), not "actively improving future prompts" (prevention layer, explicitly deferred — see 4.6).

## 4.6 Deferred: real-time proactive intervention
A real-time Slack/Teams alert ("catch a loop within 10 minutes, alert the developer before they waste hundreds of dollars") was proposed by outside research during a synthesis exercise. This conflicts with the project's established "diagnostic only, never live-intervening" philosophy (the prevention layer was explicitly deferred from day one). **Do not build this without a separate, explicit sign-off decision** — it's a product-philosophy change, not just a new metric.

## 4.7 LLMLingua-2 microservice — BUILT
- FastAPI, single `POST /compress` endpoint, Dockerized (`services/llmlingua/`), model (`microsoft/llmlingua-2-bert-base-multilingual-cased-meetingbank`) pre-warmed at container/Uvicorn startup (avoids first-request timeout).
- Node-side client (`src/services/llmlinguaProcessor.js`): 5-second timeout, fail-open (returns `null` silently on any failure, logs a warning, never crashes the logging pipeline).
- Env-configurable via `LLMLINGUA_SERVICE_URL` (defaults to `http://localhost:5001`) — never hardcode localhost in the calling code, so migrating from laptop/WSL hosting to a real VM later is a one-line env change.
- Real cross-boundary Windows↔WSL connectivity proven live: health check + a real `/compress` call with real token counts (39→22 tokens, 43.59% reduction on a generic test string — real mechanism, but not yet run against actual developer coding prompts, so treat the exact percentage as illustrative, not representative).
- Fail-open tested live: killed the service, re-ran, confirmed `null` returned with no crash.
- Runs OUT OF BAND (batch/async on logged prompts), never on the live request path.

**Important caveat established via research + your own pushback:** LLMLingua-2 is trained on natural language (meetings, QA), not code — real-world compression on developer/coding prompts will likely underperform the published lab-benchmark numbers (2×–5× compression, <1pp accuracy loss on large models per Microsoft's own paper) — those are lab numbers on QA/summarization datasets, not your actual traffic. Treat LLMLingua's output as a secondary/low-confidence signal, never the headline number (see Part 6).

**Also established:** LLMLingua-2 does NOT solve the actual biggest waste source you identified — repeated context resend from stateless coding-agent APIs (the same codebase/chat history resent every turn). That's a structural/repetition problem, not a verbosity-compression problem, and needs the separate deterministic signals in Part 6 (missed-cache-savings, discarded-output, session-level context-overlap), not LLMLingua.

---

# PART 5 — Already-fixed bugs (do not reintroduce any of these)

1. `JWT_SECRET` — no hardcoded fallback anywhere; must throw at startup if unset.
2. Mock-bypass backdoors (`if (token.startsWith('mock-')) return valid:true`) removed from real validators; any mock capability must live behind `NODE_ENV === 'test'`.
3. Hardcoded pricing fallbacks carry an explicit `cost_is_estimated: true` flag, surfaced wherever shown.
4. Docs must reflect actual shipped schema/features with real checkboxes, not prose claims.
5. `integrations` vs `proxy_routes` — kept as separate tables (see 3.1) after a real collision bug.
6. RBAC key-leak: `OR dk.user_id IS NULL` clause was leaking every unassigned/team key to every developer — fixed to strict `user_id = $1 OR team_id IN (...)`.
7. Team-key RBAC join bug: `dk.team_id IN (SELECT tm.org_id FROM team_members ...)` compared a team UUID against an org UUID (always false) — fixed to a proper `teams JOIN team_members ON t.org_id = tm.org_id` — later fully replaced by true per-team membership (item 9 below).
8. Google OAuth auth-bypass: backend was trusting a client-submitted `userId`/`email` instead of verifying the Supabase access token server-side — fixed to `supabase.auth.getUser(access_token)` server-side verification.
9. Team membership was org-wide only (no real per-team mapping) — added a true `team_id` column to `team_members` with backfill (66→21 remaining NULL for teamless orgs) and unique constraint, idempotent add-member endpoint, closing the "every org member sees every team's shared keys" leak.
10. Resend invite emails: the `sendInviteEmail` helper existed but was never actually called from `POST /api/invites` — fixed (was a silent no-op, not a config issue).
11. Vercel 404 on production: `vercel.json` route/dest path mismatch after adding an SPA-fallback rewrite for `/auth/callback` — fixed with explicit `/assets/(.*)` mapping plus SPA fallback for all other paths.
12. Proxy endpoints deletion, missing-`await` loop-detection bug, LLMLingua wrong-column bug, Anthropic cache under-counting — all covered in Part 3.2.
13. Hardcoded navbar mock user ("Jessin Sam") — replaced with real session-derived name/email; signup now collects real name; Google OAuth pulls real name from `user_metadata.full_name`.
14. Old `waste_percentage`/`wasted_tokens`/`total_tokens_used` fields showed a mathematically impossible >10,000% value in one live test with mismatched seed data — **flagged, not yet root-caused/fixed** (still open, see Part 8).

---

# PART 6 — Waste-Detection & Reporting Architecture (FULL FINAL SPEC — not yet built)

## 6.0 Core principle (non-negotiable)
**No AI ever produces a dollar amount or token count.** All money/token numbers come from deterministic formulas over raw logged data. AI is used only to (a) classify already-computed waste into a root-cause label, and (b) narrate already-computed numbers into founder-facing prose. Every AI-generated sentence must be traceable to specific evidence rows; anything not grounded is discarded, never shown.

This was reached after directly testing this exact question against multiple independent research sources and comparing their proposed architectures point-by-point — the deterministic-core + schema-constrained-narrow-LLM design was the consistent, evidence-backed answer across all of them, not a single opinion.

## 6.1 One source of truth, two presentation surfaces
- **Dashboard** = pull — founder logs in anytime, sees current cumulative state (refreshed every 1-2h).
- **Weekly/Daily report (email)** = push — same numbers frozen as of last batch run, plus an AI narrative on top, for founders who won't log in.
Never calculate these separately — one ledger, two views.

## 6.2 Founder-facing numbers — 3 buckets, NEVER blended
1. **"Waste Detected"** — headline, high-confidence, deterministic sum of:
   - Loop waste (existing Jaccard→embeddings pipeline, token cost of repeated turns beyond the first unique turn)
   - Missed-cache-savings (real provider cache fields, cache-write-premium-aware, skip sessions too short to have benefited)
   - Discarded-output waste (consecutive-prompt cosine similarity > 0.9 flags the PRIOR completion's OUTPUT tokens as wasted — output is 3-5x pricier than input, likely the highest-$ bucket, and was almost missed since most research focused only on input-side waste)
   - Unused-file-bloat (a file sent in the prompt but never referenced/edited across N turns — conditional on the proxy actually capturing structured tool-call/file-reference data, NOT YET CONFIRMED, see Part 8)
   - Session-termination-pattern (loop confirmed + session ends abruptly with no resolution = extra-confident waste signal, cheap rule-based check)
2. **"Structural Overhead"** — informational ONLY, NOT counted as waste. Context resend inherent to the AI tool's statelessness — the founder can't eliminate this without the tool itself changing. Shown for transparency, never blamed, so the number is never overclaimed to a technical founder who understands API statelessness (this distinction came from independently comparing multiple research answers — only one of several sources caught this, and it was judged the most important correction to include).
3. **"Potential Optimization"** — low-confidence, LLMLingua-2-derived compressibility estimate, clearly hedge-labeled ("estimated, not guaranteed").

## 6.3 Pipeline stages
**A. Per-request** (live proxy path, near-zero latency, never blocks/modifies the request): log raw prompt/response, token counts, timestamp. Capture provider cache fields — OpenAI `usage.prompt_tokens_details.cached_tokens`; Anthropic `usage.cache_read_input_tokens` + `usage.cache_creation_input_tokens` (verify live whether this account's Anthropic responses ever double-count cache tokens inside `input_tokens` — a known ecosystem bug pattern elsewhere, not yet specifically checked here — see Part 3.2, the under-counting direction was confirmed and fixed, but re-verify no NEW double-counting regression once real traffic flows). Capture prompt hash + longest-common-prefix vs previous turn. Capture tool-call/file-reference data if the proxy sees it (needed for unused-file-bloat, availability not yet confirmed).

**B. Every 1-2 hours** (batch, Postgres cron — no new infra like Kafka/ClickHouse needed at this scale): compute the deterministic ledger per session using the formulas in 6.2. Write to `prompt_logs`/a new `waste_ledger` table. Refresh Dashboard fields.

**C. Nightly** (heavier batch, sampled/flagged sessions only): LLMLingua-2 compressibility scoring (feeds "Potential Optimization" only). Session-termination-pattern check.

**D. Weekly** (batch, top-N most expensive/flagged sessions only, cost control): build a compact evidence packet per session (waste-bucket breakdown + a few sanitized prompt snippets). Send to platform-owned cheap LLM key (DeepSeek). Force strict JSON schema output: `{ claim, evidence_row_ids, category_enum, confidence }`. Categories e.g. `CACHE_MISS`, `IRRELEVANT_FILE_INCLUSION`, `DEBUG_LOOP`, `DISCARDED_OUTPUT`, `OVER_PROMPTING`. Run the mechanical grounding check against evidence rows — discard ungrounded claims. Render founder-facing prose from validated JSON only (never raw LLM text) → email digest + mirrored on Dashboard's "Insights" section.

## 6.4 Dashboard layout (final)
Total Spend / SaaS Spend / API Spend (existing) → **Waste Detected** (new headline card, sub-breakdown tooltip) → **Structural Overhead** (new, informational styling, not alarm-colored) → **Potential Optimization** (new, hedge-labeled) → Team Usage chart (existing) → Weekly Insights section (AI narrative, evidence-linked, click-through to source sessions).

## 6.5 What needs AI vs. what doesn't
| Computation | Method | AI involved? |
|---|---|---|
| Loop waste amount | Jaccard/embedding threshold + token count | No |
| Missed-cache-savings amount | Real provider cache fields + pricing math | No |
| Discarded-output waste amount | Cosine similarity threshold + token count | No |
| Unused-file-bloat amount | Tool-call/file-reference diff | No |
| Structural overhead amount | Token count arithmetic | No |
| Compressibility estimate | LLMLingua-2 (self-hosted ML model, not generative) | No |
| Root-cause label per flagged session | Classification into fixed enum | Yes — cheap model, schema-constrained |
| Weekly narrative prose | Summarization of pre-computed facts | Yes — cheap model, schema-constrained, grounding-checked |
| Prompt-optimization candidate + verification (4.4) | Craft + test-apply | Yes — both steps, platform's own key only |

## 6.6 Realistic savings expectation — honest, not hype
Industry marketing commonly claims "40-85% AI cost savings" — this is a near-universal vendor-blog range that stacks 5 different levers (model routing, response/semantic caching, prompt compression, batching, provider-cache adoption), not a per-company audited figure. SaaSCheck's built scope covers roughly 2-3 of those levers (loop/repeat detection, compression-as-diagnostic, cache-miss detection) — NOT model routing or batching (both explicitly out of scope for now, live-intervention risk, see 6.7). **Realistic, defensible number for founder-facing pitch: roughly 10-25% of total AI spend identified as "Waste Detected" for a typical team — not 50-90%.** Never quote the higher marketing-style range as SaaSCheck's own capability.

## 6.7 Explicitly out of scope for now (live-intervention risk)
Two of the five broader "cost-saving levers" (model-routing, semantic/response caching) require ACTIVELY modifying what's sent/returned to the developer's tool — this conflicts with the "diagnostic only, never live-modify" rule (established specifically to avoid ever breaking a client's actual output). If built at all, ship as diagnostic-only suggestions first (same trust-preserving pattern as everything else), never as live-auto-routing/live-cache-serving, without a separate explicit decision. Batching (Anthropic/OpenAI Batch APIs, ~50% discount) is mostly irrelevant to the target workload anyway (real-time coding-agent traffic, not batchable async jobs) — skip unless real usage data shows async-batchable patterns.

---

# PART 7 — Frontend (8-tab redesign — BUILT, regression-tested)

1. **Dashboard** — Total/SaaS/API spend cards (3), team usage chart. (Waste-Detected/Structural-Overhead/Potential-Optimization cards from Part 6 are the PENDING next redesign of this tab, not yet built.)
2. **Services** — Section A (API Key Services) + Section B (SaaS Subscriptions), stacked, `cost_per_1k` null-safe for non-tokenized SaaS rows.
3. **API Usage** — per-request log table, real anomaly-join to `loop_resolutions`, filters, CSV export.
4. **Budget & Alerts** — merged loop alerts + budget threshold + enforcement-mode toggle (Part 3.3), independently-tested actions.
5. **Integrations** — N-virtual-key generation from 1 real key in one atomic transaction (tested with a real rollback-on-failure case), exact model selection (not generic provider name), single grouped people+teams assignee dropdown (not a two-step type-selector), form resets fully after each submit.
6. **Team/Members** — unified accordion directory: Teams section + Individual Members section, each expandable into "AI Developer Keys" + "SaaS Subscriptions" sub-sections, "Unassigned Assets" section for pre-migration NULL-assignee data (nothing silently disappears), true per-team RBAC isolation (§5 item 9).
7. **Developer Portal** (developer's own login) — multi-key switcher, per-key token usage + suggestions breakdown (strictly isolated per developer, tested with 2 real accounts), custom-domain/proxy-base-URL display with copy button, "Prompt Optimize" button, "Prompt Library — Coming Soon" placeholder (future feature, developer will be able to save/add own prompts).
8. **Auth/Signup** — 2-step flow: Step 1 = Organisation/Individual/Developer card selector. Step 2a (Org/Individual) = email+password+Google. Step 2b (Developer) = Google-only, no email/password fields. Developer Google sign-in strictly locked to pending-invite-only (HTTP 403 + zero auto-provisioning if no invite matches the verified email). Invite-priority always wins even if attempted via the Org/Individual flow. `account_type` column (`single_person`/`organisation`) + "Convert to Organisation" button (Settings, individual accounts only, prompts for real org name).

**Navbar:** real notification bell (budget-breach + loop alerts, live data), working theme toggle (persists to localStorage), profile avatar dropdown → Edit Profile (change display name, `PATCH /api/auth/me`) + Sign Out. Mail icon removed (no defined purpose). All previously-fake/dead buttons from an early audit were fixed (missing modal-submit handlers, dead `TeamTab.jsx`/`AlertsTab.jsx` imports, Dashboard stat-card click-navigation) — confirm these are still working if picking this thread back up, they were fixed in a batch a while back and not re-verified since.

---

# PART 8 — What is genuinely NOT done / still open (confirmed via real code audits, not assumptions)

1. **Stripe billing** — zero implementation, docs-only.
2. **pgvector cross-employee clustering** — no `vector` extension in any of 21+ migrations, not built.
3. **Rate-limiting on proxy endpoints** — no middleware, a leaked virtual key has no throttling.
4. **Mistral/GLM real-key testing** — neither tested against a real account.
5. **Real Anthropic API key never used** — cache-cost math verified via mock only (Part 3.2), not against genuine live Anthropic responses. Explicitly flagged, not closed.
6. **Resend custom domain** — not verified, invite emails can currently only reach the Resend account owner's own inbox (sandbox restriction). Real developer invites will silently fail to deliver until this is done — a workaround (manually forwarding the invite link) is needed until then.
7. **Unused-file-bloat data availability** — not yet confirmed whether the proxy captures structured tool-call/file-reference data at all; needed before this waste-signal can be built.
8. **`waste_percentage`/`wasted_tokens` anomaly** — old fields showed a mathematically impossible >10,000% value once; root cause never investigated (may be moot once Part 6's new metrics replace these fields — confirm whether to just remove the old fields rather than debug them).
9. **The whole of Part 6 (waste-detection pipeline)** — fully speced, zero implementation yet. This is the next major build phase.
10. **The whole of Part 4.4 (verified prompt-optimization)** — fully speced, zero implementation yet.
11. **Real-time Slack alert** (Part 4.6) — explicitly deferred, needs separate sign-off if ever pursued.
12. **Cost at extreme usage** — no defensible hard number exists yet; original rough estimate was $60–170/month (LLMLingua hosting + embeddings + classifier calls) explicitly NOT validated against real traffic. Flat infra (Supabase, Vercel, Resend, LLMLingua VM once migrated off free WSL hosting) roughly $50-100/month before any AI-call volume is added. Recalculate for real once there are actual paying clients generating actual log volume — do not invent a precise number before then.
13. **Local Laptop Background Sync Dependency** — Ongoing `infra_usage` data refreshes only occur when the local laptop background job runner is active (gated by `DISABLE_BACKGROUND_JOBS` or `process.env.VERCEL`). The initial sync upon integration connection (`POST /api/integrations`) is executed on-demand (with a 5s fallback timeout) on Vercel, but continuous updates rely on the local laptop server being active.

---

# PART 9 — Process rules (apply to every future session on this project)

1. **Never accept a "documentation quote" without a real, checkable URL/source.** Fabricated citations happened twice early in this project.
2. **Never assume a DB table's shape — check it live.** Multiple real bugs (the `integrations` collision, the `team_members`/`teams` UUID mismatch, missing columns like `prompt_text` vs `prompt_preview`) came from exactly this mistake.
3. Architecture changes (new tables, new auth flows, changed routing) = write a plan, stop for human review, before migrating/deploying. Bug fixes to already-approved behavior can proceed directly.
4. **"Mocked/DB-seeded test passing" is NOT the finish line — ever.** This has been the single most repeated failure pattern in this entire project (Tab 6 crash despite "build compiled," fake screenshot reuse, RBAC "verified" that was actually a schema bug, and most severely: the entire proxy-forward path was deleted and every single "live test" in the project silently ran against mocks/seeds instead, undetected for a long stretch). Any claim of "verified/working/passed" must show: (a) the actual raw output, not a summary, (b) confirmation of what was actually exercised — a real upstream call, a mock server, or just a DB-seeded row read back — these are three different confidence levels and must be stated explicitly, never blurred together.
5. **AI never produces a number.** This rule (Part 6.0) applies project-wide now, not just to the waste-detection feature — any future AI-touching feature should default to this same separation (deterministic math + narrow, schema-constrained, evidence-grounded AI narration) unless there's a specific, explicitly-decided reason to deviate.
6. Cost/savings claims to the founder must always be the honest, defensible, lower number (Part 6.6) — this project already caught itself overclaiming once ("50% efficiency... would you buy this yourself?") and corrected course; don't regress to hype framing under any future pressure to "sound impressive."

---

# PART 10 — Where things stand right now / immediate next step

- Proxy restoration + critical bug fixes (Part 3.2) + budget enforcement (Part 3.3) were just completed and committed (commit `0f3526b` at time of writing) — confirm this has been pushed to `origin/main` before starting new work (user was pushing manually).
- The next planned major build phase is **Part 6 in full** (waste-detection ledger + Dashboard redesign) since its architecture is fully finalized and the underlying proxy it depends on is now genuinely working end-to-end (not just DB-seeded).
- Before or alongside that, two audit-only items should be resolved first (cheap to check, unblock real design decisions): Part 8 item 7 (unused-file-bloat data availability) and item 5 (real Anthropic key test, currently deferred by explicit user choice — "not important now").
- Do not re-litigate anything marked FINALIZED in Parts 3, 4, or 6 — those went through multiple rounds of research, cross-checking, and explicit correction (see 4.4's note about the key-usage correction) and represent settled decisions, not starting points for renewed debate.
