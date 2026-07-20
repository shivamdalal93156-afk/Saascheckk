# SaaSCheck — Implementation Plan

> How the tech stack (see tech-stack.md) and features (see features.md) actually get built, in what order, with cost/pricing logic baked in from day one — not bolted on later.

## 1. Architecture overview — THREE PLANES (final, validated)

```
PLANE 1 (spend visibility, admin-key polling — no code change, no prompt text ever)
  OpenAI / Anthropic / Mistral / Vercel / GitHub / Twilio / Datadog / Stripe / Bedrock / Azure
  + NEW: Cursor Business/Enterprise, GitHub Copilot Business/Enterprise, Antigravity (Google Cloud Billing)
  → provider_usage / infra_usage tables → dashboard rollup

PLANE 2 (prompt capture, BYOK-native coding agents ONLY — confirmed coverage table in tech-stack.md)
  Claude Code / opencode / Cline / Kilo Code / Roo Code / Aider / Zed(BYOK)
  → LiteLLM gateway (virtual key per developer) → real provider (direct, same latency)
                                                 → async log: prompt+completion+tokens+user_id
  → Stage 1 analysis (cheap, ~100% of logged prompts): LLMLingua-2 score + embeddings/clustering
  → Stage 2 analysis (real LLM cost, ONLY flagged subset, deduped per cluster): Haiku rewrite,
     session classifier, Loop Resolution Suggestion (Sonnet/DeepSeek, ~1/employee/month)
  → Report layer (on-demand + weekly digest) → founder/manager dashboard

PLANE 3 (bundled/no-key tools — spend/seat only, confirmed no prompt access, don't attempt)
  Cursor's own AI chat, Antigravity's own AI chat, GitHub Copilot chat
  → same admin-console connectors as Plane 1 cover the SPEND side of these tools already
```

Critical rule baked into the architecture: **nothing in Plane 2 ever modifies what's actually sent to the client's live LLM call.** Everything is offline/async, diagnostic, and suggestion-only. Plane 1/3 never had this risk since they never touch live traffic at all.

## 1a. Full connector build list (Plane 1 + 3, admin-key/admin-console pattern)

| # | Connector | Status | Type |
|---|---|---|---|
| 1 | OpenAI | Built | Tier 1A |
| 2 | Anthropic | Built | Tier 1A |
| 3 | Vercel | Built (reference impl) | Tier 1B |
| 4 | Manual entry (Tier 3 fallback) | Built | Manual |
| 5 | Mistral | Not built | Tier 1A, beta |
| 6 | GitHub | Not built | Tier 1B |
| 7 | Twilio | Not built | Tier 1B |
| 8 | Datadog | Not built | Tier 1B |
| 9 | Stripe | Not built | Tier 1B |
| 10 | AWS Bedrock | Not built | Tier 1B, IAM |
| 11 | Azure OpenAI | Not built | Tier 1B, RBAC |
| 12 | **Cursor Business/Enterprise** | Not built (new) | Tier 1B, admin console |
| 13 | **GitHub Copilot Business/Enterprise** | Not built (new) | Tier 1B, admin console |
| 14 | **Antigravity Organization Plan** | Not built (new) | Tier 1B, Google Cloud IAM |

## 2. The cost funnel (why this doesn't get expensive as clients scale)

The failure mode to avoid: running expensive Stage-2 LLM calls on every single prompt, which makes COGS scale 1:1 with client usage and never improves margin.

Funnel stages:
- **Stage 0 (near-$0):** log everything. Just storage.
- **Stage 1 (cheap, ~flat cost regardless of volume):** LLMLingua-2 score + embeddings, on 100% of prompts. This alone powers the entire Layer 1 feature set (waste %, loop flag, cluster surfacing).
- **Stage 2 (real cost, gated):** Haiku-tier rewrite + session classifier — only for the subset Stage 1 flags as outliers (assume ~10% of volume as a starting estimate, tune with real data), and deduped per task-cluster (one rewrite serves a whole cluster of similar prompts, not one per prompt instance).

This funnel is the single most important implementation decision in this doc — build Stage 1 filtering BEFORE Stage 2 calls are wired up, not after. If Stage 2 gets built first "to see if it works," it's very easy to accidentally leave it running unfiltered.

## 3. Per-seat cost estimate (RECALCULATED at 3,000 tokens/prompt avg — real pricing, not placeholder)

Assumptions: ~660 prompts/employee/month (~30/day × 22 working days), **3,000 tokens average per prompt+completion interaction** (revised up from an earlier too-low 500-token placeholder), ~10% flagged for Stage 2, ~22 session-classifier runs/month, ~1 confirmed loop/employee/month.

Real pricing used (confirm current rates before finalizing — verify at time of build, these move):
- Claude Haiku 4.5: $1 / $5 per MTok (input/output)
- Claude Sonnet 4.6: $3 / $15 per MTok
- DeepSeek V4 Pro (reasoning tier): ~$1.74 / $3.48 per MTok
- text-embedding-3-small (or equivalent): ~$0.02 per MTok

| Item | Volume/month | Token math | Cost/employee/month |
|---|---|---|---|
| Embeddings (all prompts) | 660 × 3,000 tok = 1.98M tok | $0.02/MTok | ~$0.04 |
| Compressibility score (LLMLingua-2) | 660 | self-hosted, no API cost | ~$0.00 |
| Prescriptive rewrite (Haiku, ~10% flagged + deduped ≈ 66 calls) | 66 × (3,000 in + 500 out) | $1/$5 per MTok | ~$0.36 |
| Session classifier (Haiku, once/session, ~22/mo, ~9,000 tok/session avg) | 22 calls | $1/$5 per MTok | ~$0.21 |
| **Loop resolution suggestion** (main USP — full failed transcript, ~8 msgs × 3,000 tok ≈ 24,000 tok in, ~800 tok out, ~1/employee/month) | 1 call | Sonnet 4.6: $3/$15/MTok | ~$0.08 |
| — same, using DeepSeek V4 Pro instead of Sonnet | 1 call | ~$1.74/$3.48/MTok | ~$0.04 |
| **Total variable cost/employee/month** | | | **~$0.65–0.70 (Sonnet) / ~$0.60 (DeepSeek Pro)** |

**Budget with buffer (retries, longer sessions, occasional larger prompts): ~$1–2/employee/month realistically.** Even at 6x the earlier token assumption, total cost stayed under $1/employee — the filter funnel (only ~10% get Stage-2 treatment, session classifier once/session, loop resolution once/month) is what keeps this flat, not small prompt sizes.

Fixed cost: LLMLingua-2 VM ~$20-40/mo, shared across all clients until real scale requires more.

**Action item:** re-run this exact table with real logged data after first pilot client, 2+ weeks of usage. Do not finalize pricing tiers off these estimates alone.

## 3a. Model choice for Loop Resolution Suggestion (the main USP feature)

This is the ONE place in the pipeline where quality should be prioritized over unit cost — volume is tiny (~1 call/employee/month), so even the most expensive option here barely moves total per-seat cost. A wrong or low-quality suggestion here damages the credibility of the entire USP in front of a client, unlike a slightly-off bulk rewrite which is low-stakes.

| Model | Fit for this task | Notes |
|---|---|---|
| **Claude Sonnet 4.6** | Best nuanced reasoning over messy multi-turn intent — likely highest quality output | Highest cost of the options, but at ~1 call/mo the absolute $ difference is trivial |
| **DeepSeek V4 Pro / R1** | Strong reasoning, open-weight (self-hostable later if volume grows), notably cheaper than Sonnet | Good default pick on cost/capability ratio — recommend A/B testing against Sonnet on real flagged loops |
| **Kimi (Moonshot K2)** | Good long-context handling, cheap | Less proven specifically for "diagnose a failed conversation and rewrite it" reasoning vs the two above — weaker natural fit |
| **GPT (4o-mini/5-mini tier)** | Middle ground | No clear edge over Sonnet or DeepSeek R1 for this exact task |

**Recommendation:** don't default to the same Haiku-tier model used for bulk Layer-2 rewrites. Run a small real-world A/B between Claude Sonnet 4.6 and DeepSeek V4 Pro/R1 on actual flagged loop transcripts once you have pilot data, and pick based on which output a human actually trusts more — not on price alone, since price differences here are pennies either way.

> [!NOTE]
> **Gemini Cost-Review Item (Follow-Up)**: 
> `gemini-3.5-flash` is currently set as the active Gemini provider model for development/E2E testing (due to rate-limiting on older deprecated models). However, its commercial pricing is significantly higher (~15x input, ~22x output cost vs `gemini-2.0-flash`), which conflicts with low-cost design principles. Before transitioning to a paid commercial key, evaluate cheaper alternatives such as `gemini-2.5-flash-lite` or `gemini-3.1-flash-lite` for this summarization/suggestion task.

## 4. Pricing tiers (mapped to feature layers)

| Tier | Features included | Buyer / trust-ladder stage | Price/seat/month (draft) | Est. margin at ~$1–2 COGS/seat (recalculated at 3,000 tok/prompt) |
|---|---|---|---|---|
| **Starter** | Cost tracking + Layer 1 diagnostics (waste score, loop flag, cluster surfacing) | Evaluating, read-only key stage of trust ladder | $5–8/seat or flat $49/mo up to 10 seats | ~75-85% |
| **Growth** | + Layer 2 (prescriptive rewrites, model-swap recs, playbook library, loop resolution USP) | Deeper trust ladder stage, wants actionable output | $10–15/seat or flat $199-399/mo team tier | ~85-90% |
| **Scale** | + priority support, deeper reporting | Larger teams | Custom, ~$15-25/seat at volume | ~90%+ |

Pricing rules:
- Seat-based, not per-token/per-request — matches how the founder/manager buyer thinks, even though actual COGS driver is prompt volume underneath.
- No %-of-savings billing in v1 — attribution disputes not worth it before validated data.
- Tier boundaries should be recalculated against real pilot-client cost data before locking final numbers.

## 5. Build order (sequenced, do not build out of this order)

1. **Prerequisite:** confirm employees are routed through LiteLLM proxy (or SDK wrapper) — NOT raw provider keys. Full prompt/completion text capture is required for everything below; Admin-key aggregate data alone cannot support any of this.
2. Ship Layer 1 (diagnostics) end to end: logging → LLMLingua-2 microservice → embeddings/clustering → basic dashboard. This is low-risk and is the demo hook.
3. Add Layer 2 on top: Haiku-tier rewrite generation (gated by Stage-1 flags, deduped per cluster) + model-swap recommendation logic.
4. Build the prompt playbook library (data-modeling exercise on existing pgvector setup — cluster → pick best-performer → store as template).
5. Tune loop-detection and cluster-comparison thresholds against 2-4 weeks of real pilot data BEFORE presenting either as a confident/ranked verdict to a client. Present as "review flagged" language until then.
6. Weekly digest + on-demand report UI, pulling from the same pipeline.
7. Layer 3 (real-time nudging) — do not start until Layer 2 has paying users actively using the rewrite/playbook features.

## 6. Resolved vs still-open decisions

**Resolved this round (no longer open):**
- Architecture is confirmed three-plane (see section 1) — not a single universal gateway.
- Prompt capture coverage is confirmed exact per tool (see tech-stack.md coverage table) — no more guessing tool by tool.
- Cursor/Antigravity's own AI chat prompt capture is deferred, not abandoned — local-file-reading is a real, technically working fallback, just fragile (confirmed broken once already via Antigravity's May 2026 forced update) and lower priority than Plane 2.

**Still genuinely open — requires real customer interviews, not more research:**
- Exact API-key-sharing behavior at real target companies (shared vs per-developer) — no public data settles this.
- Which specific coding tools your actual target customers' developers use day to day (Claude Code vs opencode vs Cursor vs something else) — determines how much of Plane 2 is immediately addressable per client.
- Whether the "failed work cost you $X" framing (validated across 4 independent research passes as the stronger pitch than "wasted tokens") actually lands with real founders/CTOs.
- Willingness to pay specifically for the Layer 2 prescriptive/loop-resolution features vs. Layer 1 spend visibility alone.
- The single highest-value question from research: **"Would you pay more for reducing failed agent work, or for reducing token cost?"** — ask this directly, it could reshape the whole pitch.
- Payment/billing stack for SaaSCheck specifically (not assumed from prior projects).
- Whether the sales pitch (brother's GTM) leads with Plane 1 (easy demo, faster to build out) or Plane 2 (harder demo, the real differentiator).
