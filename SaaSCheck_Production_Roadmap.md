# SaaSCheck — Production Roadmap (Post-Pivot)
*Model routing + skill suggestion + context truth file. Written from your confirmed decisions — nothing guessed. Flags marked ⚠️ are open engineering decisions you still need to lock before Antigravity starts.*

---

## Where you actually are

Phase 0 (loop detection, proxy, dashboard, digest, encryption) is done and live at `saascheck.software`. That was never the problem — code quality was never the bottleneck, and it still isn't. The pivot is real: loop waste alone is too small to charge for. Model routing + persistent context is a bigger, more defensible wedge, and it's also *harder* — go in with eyes open on scope, not with "not a big deal."

Target for this phase: **4–5 real users running the full stack (routing + skill + context) end to end**, not 1,000 concurrent. Stability and signal first, scale later.

---

## Phase 1 — Model routing toggle (1–2 weeks)

**What ships:** per-developer or per-org toggle. When ON, before forwarding a request, SaaSCheck classifies task complexity and suggests a cheaper model. Never auto-switches. Developer sees the suggestion, decides, and their decision trains future suggestions for similar tasks (self-reinforcing trust loop, as you specified).

**Confirmed:** Option A — run only on the suggested cheaper model, show the output, developer judges quality themselves. Cheapest to build, one API call, matches your existing single-call proxy architecture. Option B (side-by-side dual-run comparison) is a *later* paid feature, not now — 2x cost per test and needs its own comparison UI.

### Build components
- New DB table `model_routing_preferences` (org_id, developer_key_id, enabled BOOLEAN, accepted_suggestions JSONB — tracks which task categories the developer has said yes to, so repeat tasks auto-suggest without re-asking)
- Task complexity classifier — **⚠️ open decision**: reuse the existing keyword-based skill classifier (`weeklyDigestService.js`) as a first-pass heuristic (fast, zero new infra), or build a dedicated lightweight classifier. Recommend reusing the keyword classifier for v1 — you already trust its category boundaries from production use, and a second classifier is scope you don't need yet.
- Model tier mapping table: task category → suggested cheap model per provider (e.g. debug-investigation → `claude-haiku` instead of `claude-opus`)
- Suggestion surfaced in response metadata + dashboard banner, not blocking the request
- Acceptance tracking endpoint (`POST /api/routing/accept`) that flips future suggestions for that developer+category to "auto-suggest"

### Antigravity prompt — Phase 1
```
Add a model routing suggestion feature to the SaaSCheck proxy (Node.js/Express, PostgreSQL/Supabase).

Requirements:
1. New migration: model_routing_preferences table (org_id UUID, developer_key_id UUID,
   enabled BOOLEAN DEFAULT false, accepted_categories JSONB DEFAULT '{}', updated_at TIMESTAMPTZ).
2. Before forwarding a request in proxy.js, if routing is enabled for this developer_key_id,
   classify the incoming prompt using the existing keyword classifier logic from
   weeklyDigestService.js (same priority-ordered category matching: debugging, database,
   api, data-analysis, document-generation, frontend-ui).
3. Look up a static model-tier mapping (category -> cheaper model per provider) and attach
   the suggestion as response metadata (never block or auto-switch the actual request).
4. Add POST /api/routing/accept endpoint: developer confirms a suggestion was useful for a
   category, which sets accepted_categories[category] = true so future suggestions for that
   category surface more prominently.
5. This must never add blocking latency to the proxy request path — classification and
   suggestion lookup happen in parallel with or after the forward, same pattern as the
   existing async logRequestAsync() call.
6. Add a dashboard banner component showing "This task could run on {suggested_model} instead
   of {actual_model} — estimated savings: {percent}%" using existing model pricing data already
   in the codebase.

Do not implement automatic model switching. This is suggestion-only, developer-controlled via toggle.
```

---

## Phase 2 — Skill suggestion upgrade (~1 week)

**What ships:** you already have a working keyword classifier that tags sessions by category after the fact (weekly digest). Per your call: give developers all skill files, but *suggest* the specific one matching what they're actively working on — a real-time nudge, not a post-hoc report line.

**Confirmed:** not full skill-file injection into every prompt yet (that was my earlier flag — token cost per request needs to be measured against benefit first). For now: surface the suggestion sooner and more visibly, same classifier, different timing and prominence.

### Build components
- Move classification trigger from weekly-digest-only to per-session (or per N-turn threshold) so the suggestion surfaces while the developer is still working, not a week later
- Dashboard/CLI notification: "This session looks like frontend work — attach the `frontend-design` skill file for better results"
- Track which skill was suggested vs. which the developer actually attached (if detectable) — this data feeds the injection decision in a later phase

### Antigravity prompt — Phase 2
```
Move the existing session-category classifier (currently only run in weeklyDigestService.js)
to also run per-session at a lower latency, not just in the weekly cron job.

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

## Phase 3 — Context truth file, prompt+session scope (2–4 weeks)

**Confirmed:** yes, prompt+session scope first, git repo as phase 4/later. This is the real engineering risk in the roadmap — everything else above reuses infrastructure you already trust. This one needs actual design before code.

**Your reference point:** Capsule Hub (Tilantra) is already solving context-sharing in a live product. ⚠️ **Open question before Antigravity starts**: is Capsule Hub's backend shareable/reusable code, or a fully separate product on a separate domain/stack? If it's genuinely separate infrastructure, don't assume free reuse — confirm what's actually portable (the extraction logic? the storage schema? just the UX pattern?) before scoping Phase 3's timeline around it.

### The three sub-problems (don't let Antigravity blur these into one call)

**1. What counts as a "durable fact"** — not a full transcript dump. Project name, tech stack, conventions established mid-session, decisions made, open TODOs. This needs a defined schema, not "just summarize the chat."

**2. Keeping it bounded** — if you just append forever, the truth file becomes its own token-cost problem, which is exactly the waste class you're trying to eliminate. Needs periodic re-summarization (same pattern as your existing digest cron), with a hard token cap on the injected version (recommend starting at 500–800 tokens injected, full record kept separately for reference).

**3. Injection point and cost tracking** — when constructing a request for a session tied to a known project, prepend the condensed truth file to the system prompt. **This must be measured against the model-routing savings from Phase 1.** If injecting 700 tokens of context on every request erases the savings from routing to a cheaper model, you haven't solved waste — you've relocated it. Track this explicitly in the dashboard: net savings = routing savings − context injection cost.

**Injection is trigger-based, not per-request.** Sending the truth file on every single request is exactly the "relocated waste" trap — it turns a savings feature into a new cost line. Instead, inject only at two specific, cheap trigger points:

- **Trigger A — session start, known project.** First request of a new session where `project_name` matches an existing truth file. This is the actual pain moment: a developer opens a new session and has to re-explain everything. One injection per session, not per turn.
- **Trigger B — correction detected.** Reuse the existing discarded-output pattern-matching logic (Signal 3 in the waste ledger — already detects "forget that, scrap it, do X instead") to also catch correction language ("no that's wrong," "you're missing X," "that's not what I meant"). When it fires, inject the truth file into the *next* request as a repair, since the model visibly lost the thread.

This also gives you a measurable A/B signal per trigger: track `injection_trigger_type` so the dashboard can show which trigger is actually earning its cost. If correction-triggered injections aren't reducing further corrections, cut that trigger — don't keep paying for it on faith.

### Build components
- New table `context_truth_files` (org_id, project_id, content JSONB, token_count INTEGER, last_summarized_at)
- Extraction job: cheap-model call (DeepSeek, matching your existing "I'm Stuck" cost pattern) that pulls durable facts from a session's `prompt_logs`, structured — not prose dump
- Rolling summarization: triggered on a schedule or token-count threshold, folds new facts into existing truth file rather than appending raw history
- Trigger detection: session-start lookup (cheap, existing `project_name` field) + correction-language detection (extend existing discarded-output pattern matcher)
- Injection logic in proxy.js: fires only on Trigger A or B, looks up truth file by project, caps at token limit, prepends to system prompt
- Dashboard line item: "Context injection cost" broken out by trigger type, alongside existing waste ledger categories, so net effect per trigger is honest and visible

### Antigravity prompt — Phase 3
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
   suggestionGenerator.js for the "I'm Stuck" feature) to extract durable facts from recent
   prompt_logs rows for a project, and merges them into the existing truth file rather than
   replacing it wholesale.
4. Trigger extraction on a threshold: every 10 new turns for a project, OR once every 24 hours,
   whichever comes first.
5. Enforce a hard cap: when constructing the injectable version of the truth file, truncate/
   prioritize down to 700 tokens maximum (measure with a token counter, not character count).
   Keep the full un-truncated version in the DB for reference; only the capped version gets
   injected into requests.
6. Build two injection triggers, not a per-request default:
   a. Session start: when a request's session_id is new (first request seen for that session_id)
      AND its project_name matches an existing context_truth_files row, inject.
   b. Correction detected: extend the existing discarded-output pattern matcher (used for
      Signal 3 in the waste ledger) to also flag correction language in a developer's message
      ("no that's wrong", "you're missing", "that's not what I meant" style patterns). When
      flagged, inject the truth file into the immediately following request only.
7. In proxy.js, injection only fires on trigger (a) or (b) above — never on every request.
   Add an injection_trigger_type field ('session_start' | 'correction_detected') logged per
   injection event.
8. Add a "context_injection_cost_usd" column, broken out by injection_trigger_type, to the
   waste_ledger computation (or a new adjacent table), shown next to model routing savings in
   the dashboard — net savings per trigger type must be visible, not just gross.

Do not build git repository ingestion in this pass. Do not let the extraction prompt just
summarize the whole conversation in prose — it must return the structured JSON schema above.
Do not inject on every request — only on the two triggers above.
```

---

## Phase 4 — Git repo context (deferred)

Confirmed as phase 2 (later), not now. Don't scope this until Phases 1–3 are validated with your 4–5 real users. When you do get here, the real problems are: repo chunking/sync with commits, and a security posture change — you'd be handling potentially private, proprietary code, which is a different trust bar than proxying API calls. Worth its own roadmap pass when you're actually there.

---

## Sequencing and dependency notes

- Phases 1 and 2 can run **in parallel** — they touch different code paths (routing suggestion vs. classifier timing) and neither blocks the other.
- Phase 3 should start **after** Phase 1 ships, because you need the model-routing savings number to exist before you can honestly measure "does context injection erase the savings." Building them simultaneously means you can't isolate which change caused which cost shift.
- Don't touch Phase 4 until you have real usage data from 1–3.

## What "done" looks like before you go back to customers

- Toggle exists, suggestions are visibly correct on your own real sessions (not just theoretically correct)
- Skill suggestions are showing up mid-session, not just in the weekly digest
- Context truth file has a visible net-savings number in the dashboard — routing savings minus injection cost, not just gross savings
- All of this tested on the 4–5 real users, not just internal dogfooding — you already know internal-only testing hid the false-positive loop bugs until Context Capsule Hub usage surfaced them. Same risk applies here.

## Honest risk flags

1. **Model routing trust risk** — a wrong suggestion (routes to a model that clearly underperforms) kills developer trust fast, and trust is the whole mechanism the toggle depends on. Test suggestion accuracy carefully before wide rollout, even among your 4–5 users.
2. **Capsule Hub reuse is unconfirmed** — don't bake "we already built this" into the timeline until you've checked whether the Tilantra codebase actually shares anything reusable with SaaSCheck's backend, or if it's just a similar idea on separate infrastructure.
3. **Net waste math is the whole point** — if context injection costs more than model routing saves, you haven't fixed the problem, you've moved it. The trigger-based design (session-start + correction-detected, not per-request) is what keeps this honest — don't let scope creep turn it back into a per-request default later without re-checking the math.
4. **Billing model, confirmed**: SaaSCheck is BYOK (bring your own key) — customers provide their own provider API key via the Admin Portal, encrypted and stored per org. Model routing suggestions run under the customer's own key and their own bill, so routing carries zero new cost exposure for you. Only the "I'm Stuck" breakout and the context extraction job run on SaaSCheck's own account (DeepSeek), absorbed as small, rate-limited platform overhead — same pattern, no new exposure.
