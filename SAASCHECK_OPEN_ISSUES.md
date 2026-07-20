# SaaSCheck — Open Issues (must resolve before continuing build)

These are things your 4 chats never actually agreed on, or agreed to check and then didn't confirm. Starting a new chat without resolving these = same mess again, just under a different topic.

---

## ISSUE 1 — Loop detection algorithm — RESOLVED ✅

Was: three different methods specced across three docs (Jaccard vs cosine-embeddings vs embeddings+Haiku), never unified.

**Final decision (now in MASTER_CONTEXT.md §5.1 and §5.2):**
- Cascading detection: Jaccard on raw text first (free) → escalate to cosine/embeddings only when Jaccard is borderline. Never run on LLMLingua-compressed text.
- Loop confirmation is rule-based (math), not LLM judgment. LLM only runs post-confirmation, once, to summarize + suggest.
- Added on top: a lightweight incremental session **state-graph** (current/superseded tagging) is fed to the LLM alongside raw text — reduces the LLM's timeline-guessing without replacing raw text as ground truth.
- Batch/report path keeps the full detection gate; the on-demand "stuck" button skips the gate (the click itself is the confirmation) and goes straight to the LLM with raw text + state-graph + similarity-as-hint.

**Action needed now**: go rewrite `PHASE2_LOOP_RESOLUTION_SPEC.md`, `PHASE2_PROXY_SPEC.md`, and `features.md` to match this — they still contain the old, contradictory versions. Paste MASTER_CONTEXT.md §5.1/§5.2 into your build chat and have it resync those three docs.

---

## ISSUE 2 — Was the Plane 2 implementation ever verified with REAL (non-mocked) calls?

Last confirmed status: automated verification passed, but only against a **mocked upstream** (port 8081) and possibly a **mocked/unset `SAASCHECK_ANALYSIS_API_KEY`**.

Never confirmed in the transcript:
- A real proxy route pointed at a real upstream (real DeepSeek/OpenAI/Anthropic) actually forwarding traffic correctly.
- `suggestionGenerator.js` actually calling DeepSeek with a real `SAASCHECK_ANALYSIS_API_KEY` and returning a real, coherent suggestion (not a mock).
- Whether `SAASCHECK_ANALYSIS_API_KEY` is currently set in `.env` with a real key at all.

**Action**: Before any new feature work, run one real end-to-end test: real proxy route → real DeepSeek call → paste the raw, non-mocked output here. If this hasn't been done, treat Plane 2 as "code complete, functionally unverified," not "done."

---

## ISSUE 3 — `integrations` table shape was flagged as unconfirmed

It was flagged twice that the migration for `inference_api_key` assumes `integrations` is one row per `(org_id, provider)` — but nobody in the transcript pasted the actual current table definition to confirm this. If it's actually one row per `org_id`, a single key column will collide the moment an org connects both OpenAI and Anthropic.

**Action**: Paste your current actual `integrations` table schema (from Supabase or `DATABASE_SCHEMA.md`, whichever is real) into the new chat before asking for any migration involving that table.

---

## ISSUE 4 — Mistral and GLM/Z.ai tier status still open

- Mistral: re-opened as a likely Tier 1 candidate (Admin-role key, not Enterprise-gated) — but never actually tested with a real Admin key.
- GLM/Z.ai: still fully unresolved — no confirmed usage-history API, only a delayed billing console.

**Action**: Not blocking, but don't build Mistral/GLM connectors as if they're confirmed Tier 1/3 — they're still "needs a real test" status.

---

## ISSUE 5 — Datadog "parent-level organization" caveat unconfirmed

`historical_cost`/`estimated_cost` endpoints say they're "only accessible for parent-level organizations" — never confirmed what this means for a normal single-org account, or whether your target client segment (10–50 person agencies) would even qualify.

**Action**: Verify with a real Datadog account before shipping this connector as Tier 1.

---

### How to use this in your new chat

Paste `SAASCHECK_MASTER_CONTEXT.md` first, then paste this file, then say explicitly which of these 5 issues you want to resolve first. Don't let a new chat "helpfully" re-decide something already settled in the master context — if it tries, point it back at the relevant section.
