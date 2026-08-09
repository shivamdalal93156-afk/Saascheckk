# SaaSCheck — Complete Build Plan (Current State + Full Path Forward)
*Written from everything actually built, tested, and decided so far. Nothing guessed. Where something is still an open decision, it's marked explicitly — not filled in with an assumption.*

---

## Part 1 — Where You Actually Are

### Shipped and verified

**1. Client-disconnect stream abort** — commit `64b58e7`
When a developer disconnects mid-stream (closes IDE tab, cancels generation), the proxy now aborts the upstream provider call immediately instead of letting it run to completion and burning tokens on an unread response. Empirically verified: mock upstream server confirmed stopped generating at chunk 1 of 10 after client abort — not just that the client-side response ended, the actual upstream call was cut. `res.off('close', ...)` cleanup confirmed in a `finally` block on both normal-completion and abort paths, so there's no listener leak on long-running processes.

**2. In-memory pre-forward auth/budget cache** — commit `29ac462b`
Replaces 3-4 synchronous SQL queries per request (developer key lookup, budget check, session lookup) that were adding ~30-50ms to every proxy call. Built with correctness prioritized over speed:
- Write-through invalidation wired to every real mutation event (key created/revoked, proxy route changed, budget threshold crossed, budget manually reset) — not just TTL expiry
- Bounded TTL safety net (30-60s) even with invalidation in place, so an invalidation bug produces small bounded staleness, not unbounded
- Fail-closed on cache errors — if the cache layer itself throws, falls back to direct DB query, never assumes "allowed"
- Test 6c verified explicitly in both directions: a valid key stays authorized when the cache is broken (no false-reject), and a revoked key stays rejected when the cache is broken (no fail-open)
- Honest scope note: the speedup is conditional on Vercel warm-container reuse — cold starts get zero benefit from it. This is documented in code, not oversold.

**3. Model routing — Phase 1, original build** — commit `b65345d`, **now superseded, see Part 2**
Original build was suggestion-only (never auto-switched the model). This did not match your actual spec and is being corrected — see Part 2 below. Do not treat the original commit as final; the behavior is changing.

### Known outstanding item

**Real-traffic verification for model routing was never completed** on the original suggestion-only build, and now the behavior itself is changing anyway. Fold this into the verification step for the corrected version (Part 2) rather than doing it twice.

---

## Part 2 — Model Routing, Corrected Design (Build This Next)

### What was wrong

The original build only surfaced advisory suggestions and never changed the actual outgoing request — confirmed via direct code audit (`req.body` passed through untouched to `fetch()` in both OpenAI and Anthropic route handlers). This did not match the actual spec.

### Your actual spec, confirmed

**This is a single on/off switch. Toggle ON = every eligible request auto-routes to a cheaper model from that point forward. Toggle OFF = complete passthrough.** No per-category trial period, no "suggest first, accept later" gate. Simple binary behavior.

### What decides "cheaper model," corrected

The original classifier used static keyword matching (`error|exception|traceback` → debugging category → cheap model). A direct source-code audit of Portkey, Bifrost, and Helicone (your three reference repos) confirmed **none of them do content-aware or cost-aware routing** — all three are purely rule-based (operator config, weighted random, HTTP-status failover). None analyze what a prompt actually asks before picking a model. This means keyword matching wasn't behind industry practice — but it also wasn't ahead of it. The real reference point is **RouteLLM** (LMSYS, ICLR 2025): a trained classifier that routes based on learned query complexity from preference data (real outcomes: did the cheap model actually perform fine on this prompt, or did it need the expensive one), not keyword vocabulary.

You don't have preference data yet to train a full RouteLLM-style classifier. Building one now would be building on fabricated confidence. So this ships in two honest phases:

**Phase A (build now): LLM-based complexity judge, not keyword matching.**
A fast, cheap model call (same DeepSeek pattern already used for the "I'm Stuck" feature and context extraction) scores the actual prompt's reasoning complexity — not its vocabulary. This is the same technique production systems like AWS Bedrock's intelligent prompt routing and Martian use at the classification step. It's a real complexity assessment instead of a keyword guess, and every classification gets logged — which is what makes Phase B possible later.

**Phase B (later, once real usage accumulates): trained classifier on your own data.**
Once `routing_suggestions_log` has real outcomes from actual customer usage, train a proper RouteLLM-style classifier on that data. This becomes a genuine moat — tuned to your actual customers' actual task patterns, not a generic public benchmark.

### Safety layer: cascade with escalation

Auto-routing without a safety net is genuinely risky — a wrong complexity judgment silently degrades a developer's output with no recovery. The fix, and the actual pattern serious production routing systems use (FrugalGPT-style cascading): route to the cheap model first, but validate the output cheaply before it reaches the developer. If validation fails (malformed output, low-confidence signal, structural mismatch — e.g. expected JSON came back broken), auto-escalate to the strong model instead of the developer silently receiving a bad answer. This is what makes aggressive auto-routing safe to run by default instead of something that quietly erodes trust the first time it guesses wrong.

### Build order for Part 2

1. **Fix the toggle to actually auto-route** (rewrite `req.body.model` before forwarding, when toggle is ON and a cheaper model is available on the org's configured providers — reusing the existing provider-availability filter from Rank 1's era of work, unchanged)
2. **Replace keyword classification with the complexity judge** (async, non-blocking, fails back to keyword matching if the judge call itself fails — never fails toward "unclassified")
3. **Add the cascade-escalation safety layer** (validate cheap-model output, auto-escalate on failure) — this is what makes toggle-ON safe to leave on by default
4. **Log everything** (complexity score, routed model, whether escalation triggered) into `routing_suggestions_log` — this is the data flywheel for Phase B's future trained classifier

### Antigravity prompt — Part 2, steps 1 and 2 combined (send this first)

```
Fix the model routing feature in SaaSCheck (src/routes/proxy.js, modelRoutingService.js,
taskClassifier.js) to match the actual spec: a single on/off switch that auto-routes eligible
requests, using a real complexity judge instead of keyword matching.

PART A — Fix auto-routing behavior:
1. When model_routing_preferences.enabled = true for a developer_key_id: every eligible request
   should have req.body.model automatically rewritten to a cheaper model BEFORE forwarding to
   the upstream provider — not just logged as a suggestion. No per-category approval gate, no
   waiting for prior acceptance — toggle ON means auto-route starts immediately.
2. When enabled = false: complete passthrough, req.body.model untouched, exactly as today.
3. Keep the existing provider-availability filter unchanged (only route to a model on a provider
   the org actually has a configured key for; if no cheaper model is available, do nothing — no
   substitution, no log entry).
4. Remove or repurpose accepted_categories — it should no longer gate whether auto-routing
   happens. Keep it only as a historical log if useful, not as a control mechanism.
5. Update the dashboard toggle copy (currently "Never auto-switches models" — this is now
   incorrect) and the notification/banner UI (should say "auto-routed to X" for switched
   requests, not "suggested X").

PART B — Replace keyword classification with an LLM-based complexity judge:
1. Build classifyComplexity(promptText) in taskClassifier.js: a fast, cheap model call (same
   DeepSeek Chat provider pattern already used in suggestionGenerator.js) that scores the
   incoming prompt's actual reasoning complexity on a fixed scale (e.g. 1-5: trivial / simple /
   moderate / complex / expert-reasoning-required) based on what the task actually requires —
   not keyword matching.
2. This must stay in the async, non-blocking evaluation path — never add latency to the live
   proxy request.
3. Map complexity score to a suggested model tier; this replaces the keyword-category lookup
   as the input to getSuggestedModel(), but the provider-availability filtering logic inside
   getSuggestedModel() itself stays unchanged.
4. If the complexity-judge call fails or times out, fall back to the existing keyword classifier
   — fail toward the old known-safe behavior, never toward unclassified/unrouted.
5. Log the complexity score alongside every entry in routing_suggestions_log, along with which
   model was actually used, whether it was auto-routed, and the original vs. final model — this
   is building the training data for a future learned classifier (do not build that classifier
   now, just make sure the data being logged would support it later).

TESTING — update test_model_routing_service.js:
a. Toggle OFF: confirm req.body.model passthrough is completely unchanged.
b. Toggle ON, cheaper model available: confirm req.body.model is actually rewritten before the
   upstream fetch call — inspect the actual outgoing request body, not just the returned
   suggestion metadata.
c. Toggle ON, no cheaper model available on the org's configured providers: confirm passthrough,
   no log entry.
d. Complexity judge failure simulated: confirm fallback to keyword classifier still produces a
   usable classification, doesn't crash or skip routing entirely.
e. Sanity check the complexity judge against a few real sample prompts — a one-line "fix this
   typo" should never score complex; a multi-file cross-cutting refactor should never score
   trivial.

Do not build the cascade-escalation safety layer (validating cheap-model output and
auto-escalating on failure) in this pass — that's the next build after this one, once
auto-routing and the complexity judge are confirmed working. Do not build a trained
RouteLLM-style classifier in this pass — that needs labeled data this change is starting to
collect, not code that exists yet.
```

---

## Part 3 — Cascade-With-Escalation Safety Layer (build after Part 2 is verified)

Not started yet. This is what makes leaving auto-routing on safe by default, instead of something that occasionally silently degrades output with no recovery path. Scope this properly once Part 2 is confirmed working — needs its own design pass on what "validation failure" actually means per task category (malformed JSON, empty response, obvious refusal, etc.) before it's ready for an Antigravity prompt. Don't rush this one; a bad validation heuristic here is worse than no safety layer, because it either escalates too often (erasing the savings) or not often enough (defeating its purpose).

---

## Part 4 — Skill Suggestion Upgrade (can run in parallel with Part 2/3)

**Status**: should be in progress or ready to start — no dependency on the model routing corrections above, touches different code paths.

**What ships**: the existing keyword classifier (already trusted in production for weekly digest categorization) gets triggered per-session instead of only in the weekly cron job, and surfaces a real-time suggestion: "This session looks like frontend work — attach the `frontend-design` skill file." Not full skill-file injection into every prompt yet — that's a separate cost/benefit question for later. This phase is about timing and visibility of the existing classification, not new classification logic.

### Build components
- Extract `classifyTaskAndRecommendSkill` into a shared module callable from both the weekly digest job and a new real-time trigger
- Trigger classification after every N turns in a session (start with N=3, configurable)
- Dashboard notification when a category is confidently matched
- Log `skill_suggestions` (org_id, session_id, category, skill_name, shown_at, developer_acknowledged) to measure correlation with fewer turns-to-resolution later

### Antigravity prompt — Part 4
```
Move the existing session-category classifier (currently only run in weeklyDigestService.js)
to also run per-session at low latency, not just in the weekly cron job.

Requirements:
1. Extract the classifyTaskAndRecommendSkill logic into a shared module callable from both
   the weekly digest job and a new real-time trigger.
2. Trigger classification after every N turns in a session (use existing developer_turn_number
   grouping from prompt_logs) — start with N=3, make it configurable.
3. When a category is confidently matched, surface a suggestion via the existing dashboard
   notification pattern: "This session looks like {category} work — consider attaching the
   {skill_name} skill file."
4. Log suggestion_shown events to a new table skill_suggestions (org_id, session_id, category,
   skill_name, shown_at, developer_acknowledged BOOLEAN DEFAULT false) so we can measure whether
   suggestions correlate with fewer turns to resolution later.
5. Keep the existing keyword priority order unchanged (debugging > database > api > data-analysis
   > document-generation > frontend-ui) — do not reclassify or retune thresholds in this pass.
```

---

## Part 5 — Context Truth File, Prompt+Session Scope (after Part 2 ships real routing-savings data)

**Sequencing reason**: you need real routing-savings numbers from actual sessions before you can honestly measure whether context injection cost erases those savings. Building both simultaneously means you can't isolate which change caused which cost shift.

### Injection is trigger-based, not per-request

Sending the truth file on every request is exactly the "relocated waste" trap — it turns a savings feature into a new cost line. Two trigger points only:

- **Trigger A — session start, known project.** First request of a new session where `project_name` matches an existing truth file. One injection per session.
- **Trigger B — correction detected.** Reuse the existing discarded-output pattern matcher (Signal 3 in the waste ledger) to also catch correction language ("no that's wrong," "you're missing X"). When it fires, inject the truth file into the next request only, as a repair.

Track `injection_trigger_type` per event so the dashboard can show which trigger is actually earning its cost — cut any trigger that isn't measurably reducing waste.

### The three sub-problems, scoped separately
1. **What counts as a "durable fact"** — structured schema (tech stack, conventions, key decisions, open items), not a prose transcript dump.
2. **Keeping it bounded** — rolling re-summarization, hard token cap on the injected version (~700 tokens), full record kept separately for reference.
3. **Net-savings tracking** — `context_injection_cost_usd` broken out by trigger type, shown next to routing savings in the dashboard. If injection costs more than routing saves, you've relocated waste, not fixed it — this must be visible, not buried.

### Antigravity prompt — Part 5
```
Build a context truth file system for SaaSCheck, scoped to session/prompt data only (no git
repo integration yet — that's a separate future phase). Injection must be trigger-based, not
sent on every request.

Requirements:
1. New migration: context_truth_files table (id UUID, org_id UUID, project_name TEXT,
   content JSONB NOT NULL DEFAULT '{}', token_count INTEGER DEFAULT 0,
   last_summarized_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(),
   CONSTRAINT unique_org_project UNIQUE (org_id, project_name)).
2. Define the truth file schema explicitly as structured JSON, not free text:
   { "tech_stack": [...], "conventions": [...], "key_decisions": [...], "open_items": [...] }
3. Build an async extraction job (same async pattern as logRequestAsync — must not block the
   proxy request path) that periodically calls DeepSeek Chat (same provider used in
   suggestionGenerator.js) to extract durable facts from recent prompt_logs rows for a project,
   merging into the existing truth file rather than replacing it wholesale.
4. Trigger extraction on a threshold: every 10 new turns for a project, OR once every 24 hours,
   whichever comes first.
5. Enforce a hard cap: the injectable version of the truth file is truncated/prioritized down
   to 700 tokens maximum (measure with a token counter, not character count). Keep the full
   un-truncated version in the DB for reference; only the capped version gets injected.
6. Build two injection triggers, not a per-request default:
   a. Session start: first request seen for a session_id, where its project_name matches an
      existing context_truth_files row.
   b. Correction detected: extend the existing discarded-output pattern matcher (Signal 3 in
      the waste ledger) to also flag correction language in a developer's message. When flagged,
      inject the truth file into the immediately following request only.
7. In proxy.js, injection only fires on trigger (a) or (b) — never on every request. Log an
   injection_trigger_type field ('session_start' | 'correction_detected') per injection event.
8. Add a "context_injection_cost_usd" column, broken out by injection_trigger_type, shown next
   to model routing savings in the dashboard — net savings per trigger type must be visible,
   not just gross.

Do not build git repository ingestion in this pass. Do not let the extraction prompt just
summarize the whole conversation in prose — it must return the structured JSON schema above.
Do not inject on every request — only on the two triggers above.
```

---

## Part 6 — Deferred (do not start until 1-5 are validated with real users)

**Git repo context (Phase 4/original numbering)**: repo chunking, sync with commits, and a real security posture change since you'd be handling potentially private code — different trust bar than proxying API calls. Worth its own scoping pass when you're actually there.

**Infra Rank 3-5 from the Bifrost/Helicone audit** (categorized retries with exponential backoff+jitter, monolith decomposition of `proxy.js` into provider adapters, standardized pluggable cache interface for future caching signals): real improvements, lower urgency than what's already shipped. Revisit after Part 2/3 land.

---

## Part 7 — Business Decisions Still Open (not engineering, need your call)

- **Pricing model**: still undecided. Your competitive set has three live models — Portkey (log-volume based), LoopGuard (free, no paid tier), and generic %-of-spend. This blocks the pitch deck's ask slide and needs a decision independent of any further building.
- **Org-level routing toggle default**: explicitly left as developer-level only, per your call — not revisited.

---

## Part 8 — Competitive Positioning, Confirmed From Direct Code Audit

A full source-code audit (not docs/marketing) of Portkey, Bifrost, and Helicone confirmed: **none of the three do content-aware or cost-aware model routing.** All three are purely operator-configured rule/failover routers — weighted random selection, header-condition matching, HTTP-status retry logic. Not one line of code in any of them analyzes prompt difficulty or token pricing to pick a cheaper model. Their "smart routing" marketing language means operator-defined JSON conditions, not prompt analysis.

This means the complexity-judge + auto-route design in Part 2 is genuinely ahead of what's in these reference codebases, not catching up to something they already solved. LoopGuard remains the closest waste-detection competitor (loop detection only, free, local, no team visibility). Portkey's Palo Alto acquisition (May 2026) shifted it toward enterprise-security buyers, widening rather than narrowing the gap for your 10-50 person target market.

---

## Sequencing Summary

1. **Now**: Part 2 (auto-route fix + complexity judge) — send the prompt above
2. **Parallel with Part 2**: Part 4 (skill suggestion upgrade) — no dependency conflict
3. **After Part 2 verified**: Part 3 (cascade-escalation safety layer) — needs its own design pass first
4. **After Part 2 ships real savings data**: Part 5 (context truth file)
5. **Deferred until 1-5 validated with real users**: Part 6 (git repo context, infra Rank 3-5)
6. **Independent of engineering, needs your decision**: Part 7 (pricing)

## What "done" looks like before going back to customers

- Toggle actually auto-routes when ON, verified by inspecting the real outgoing request body, not just suggestion metadata
- Complexity judge producing sane classifications on real sample prompts, with keyword-classifier fallback confirmed working
- Cascade-escalation layer catching at least the obvious failure cases (malformed output, empty response) before wider rollout
- Skill suggestions appearing mid-session, not just in the weekly digest
- Context truth file showing net savings (routing minus injection cost) as a visible number, not just gross
- All of the above tested on your actual 4-5 real users, not just internal dogfooding — the same class of bug (false-positive loops, the 45% cost-calc bug) only surfaced under real multi-hour usage before, not synthetic tests
