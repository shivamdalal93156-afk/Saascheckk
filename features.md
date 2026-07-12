# SaaSCheck — Feature Set (Full List)

> This is the authoritative feature list. Every feature below must be accounted for in the build — mark status as it progresses (Not started / In progress / Shipped). Do not silently drop a feature without updating this doc and explicitly flagging why.

## Original four feature sets (already scoped, confirmed)
1. **Cost tracking per employee / per project**
2. **Prompt efficiency analysis** (expanded heavily below — this is now three sub-features, not one)
3. **Model swap recommendations**
4. **Expense reporting**

## Onboarding — Five-step trust ladder (now fully defined, tied to the three-plane architecture)
1. **Read-only connect** — client pastes a read-only admin key (Plane 1/3 connectors). Aggregate spend/usage only, zero code touched. Instant dashboard.
2. **Self-hosted gateway** — client runs the LiteLLM container on their own infra, using a config you provide. Full prompt+completion (Plane 2), but stays on their infrastructure — zero dependency on your uptime.
3. **Hosted gateway, non-prod traffic** — client routes internal/dev-side coding-agent traffic (Claude Code, opencode, Cline, etc.) through your hosted gateway. Full prompt+completion for dev-side usage only, no customer-facing risk.
4. **Hosted gateway, production traffic** — client also routes their live product's AI calls through your gateway. Full data across everything, real uptime dependency now.
5. **Dedicated/SLA-backed instance** — isolated infra, uptime guarantee, possibly VPC peering. Enterprise-tier trust.

Pricing tiers map directly to these steps — see implementation.md section 4.

## Layer 1 — Diagnose (free-tier hook, low risk, ship first)
- [ ] **Token/cost tracking** per employee and per project (existing feature set #1)
- [ ] **Compressibility / waste score** per prompt — via LLMLingua-2, offline/async only, never rewrites live traffic
  - Report shows: tokens sent, estimated % compressible, estimated $ savings if optimized
- [ ] **Loop detection** — flags "possible loop, needs review" (never "confirmed waste" until thresholds are tuned on real usage data)
  - Signal 1: cosine similarity across consecutive prompts in a session (embeddings)
  - Signal 2: end-of-session Haiku-tier classifier ("did this resolve, or retry without progress")
- [ ] **Cluster comparison (surfaced patterns, not verdicts in v1)** — task-similarity clustering via pgvector; show token spread within a cluster as "patterns for a human to interpret," NOT an automated "employee A wastes vs B" ranking until validated over months against real outcomes

## Layer 2 — Prescribe (paid tier, the actual product)
- [ ] **Concrete prompt rewrite suggestion** — human-readable, copy-pasteable replacement prompt (Haiku-tier call, only on flagged outliers, deduped per cluster — not per raw prompt instance)
- [ ] **Model-swap recommendation** — pairs with waste report: "ran on Model X, last N similar tasks met quality bar on cheaper Model Y — swap and save $Z/mo" (existing feature set #3)
- [ ] **Prompt playbook library** — best-performing prompt per recurring task cluster saved as a shared team template; grows over time into client-specific institutional knowledge (this is the retention/switching-cost feature — don't deprioritize it)
- [ ] **★ Loop resolution suggestion — MAIN USP, previously missing from this doc.** When a loop is detected (Layer 1 signal), feed the ENTIRE failed session transcript (not just one prompt) to a stronger model. Output required: (a) the single ideal prompt that would've gotten the same answer in message 1, (b) a one-line reason the original attempts failed (vague instruction / missing context / wrong framing / etc — whatever it actually was), (c) estimated messages/tokens/time saved. Shown as a before/after card: "Session on [date], 8 messages, 45 min → could've been 1 message. Here's the prompt." This is proof using the client's own failed conversation as evidence — stronger than any waste-percentage number, and hard for competitors to copy since it needs full transcript capture.
  - Runs ONLY on confirmed loops (~1/employee/month at typical volume) — do not run this on every session, only actual detected loops.
  - Model choice deliberately NOT the same Haiku-tier model used for bulk Stage 2 rewrites — quality matters more than unit cost here because volume is tiny and a wrong/lame suggestion kills the credibility of the entire USP in front of a client. See implementation.md for model comparison (Claude Sonnet vs DeepSeek R1/V4 Pro vs Kimi vs GPT).

## Layer 3 — Prevent (v2/v3, do not build before Layer 2 is validated with paying users)
- [ ] **Real-time nudge** — Slack/IDE-level suggestion at point of sending an inefficient prompt, powered by the Layer 2 playbook

## Reporting
- [ ] **On-demand mid-day report** — user/manager can trigger a report anytime, not just wait for the weekly digest
- [ ] **Weekly digest** — sent to founder/manager, per project, aggregated per employee: token spend, waste %, loop flags, cluster-normalized comparison (framed as patterns, not verdicts, until validated)
- [ ] **Expense reporting** (existing feature set #4) — full cost breakdown, likely for finance/founder use, separate from the behavioral/efficiency reports above

## Explicit non-goals for v1 (do not build, listed so nobody "helpfully" adds them)
- Live prompt rewriting / auto-swap on the actual request path — diagnostics and suggestions only, human always in the loop
- Automated employee ranking/verdicts from cluster comparison — surfaced patterns only until validated
- %-of-savings billing/attribution logic
- Real-time inline nudging (Layer 3)
- Any white-labeled third-party dashboard as the core product surface
