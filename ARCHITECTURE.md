# SaaSCheck — ARCHITECTURE (canonical, single source of truth)

> If any other doc, any Antigravity output, or any old chat contradicts this file, THIS FILE WINS. Update this file the moment a real architecture decision changes — don't let decisions live only in chat history.

## The system in one diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│ PLANE 1 — SPEND VISIBILITY (admin-key polling, zero code change)     │
│ OpenAI, Anthropic, Mistral, Vercel, GitHub, Twilio, Datadog, Stripe, │
│ Bedrock, Azure, Cursor Business, Copilot Enterprise, Antigravity Org │
│ → provider_usage / infra_usage tables → dashboard rollup             │
│ NEVER exposes prompt text. This is the ENTIRE product for Phase 1-3. │
└─────────────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────────────┐
│ PLANE 2 — PROMPT CAPTURE (BYOK-native coding agents ONLY)            │
│ Claude Code, opencode, Cline, Kilo Code, Roo Code, Aider, Zed(BYOK)  │
│ → LiteLLM gateway (virtual key/dev) → real provider (direct, async   │
│   log) → Stage 1 (LLMLingua-2 + embeddings, ~100% of prompts)        │
│        → Stage 2 (Haiku rewrite / classifier / Loop Resolution,      │
│                    ONLY flagged subset, deduped per cluster)         │
│ GATED — do not build until customer interviews confirm demand.       │
└─────────────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────────────┐
│ PLANE 3 — BUNDLED/NO-KEY TOOLS (Cursor chat, Antigravity chat,       │
│ Copilot chat) — spend/seat visibility ONLY via Plane 1's admin-      │
│ console connectors for these same tools. NO prompt capture possible. │
│ Do not attempt. Local-file-reading fallback exists but is explicitly │
│ deferred — see tech-stack.md "explicitly rejected approaches."       │
└─────────────────────────────────────────────────────────────────────┘
```

## The one rule that governs everything above
**Plane 1 never touches live traffic and never depends on our uptime. Plane 2, when built, forwards live traffic directly to the real provider and only ever logs asynchronously — it never sits in the critical path in a way that can slow or break a client's actual request.** Any design that violates this rule gets rejected regardless of who proposed it, including Antigravity, including a "clever" workaround that resurfaces the old synchronous-proxy idea in disguise.

## Build phases (see BUILD_PHASES.md for live status/checklist)
1. Backend foundation — schema + OpenAI + Anthropic connectors (Plane 1)
2. Minimal proof-of-data frontend
3. Expand Plane 1 connectors (Vercel → GitHub → Twilio → Datadog → Stripe → Cursor/Copilot/Antigravity admin consoles → Bedrock/Azure)
4. Real frontend/design pass, against real data shapes
5. Plane 2 — ONLY after customer interviews confirm demand (see implementation.md section 6 for the open validation questions)

## Feature layers (full detail in features.md) — how they map to planes
- **Layer 1 (Diagnose)** — cost tracking, waste score, loop detection, cluster surfacing. Cost tracking runs on Plane 1 data alone. Waste score/loop detection/clustering require Plane 2 data — cannot ship until Plane 2 exists.
- **Layer 2 (Prescribe)** — prescriptive rewrites, model-swap, playbook, Loop Resolution Suggestion (the USP). All require Plane 2.
- **Layer 3 (Prevent)** — real-time nudging. Deferred indefinitely, requires validated Layer 2.

## Documents in this project, and what each owns
| File | Owns |
|---|---|
| **ARCHITECTURE.md** (this file) | The single-page mental model. Read this first, always. |
| **PROCESS.md** | How AI-assisted building actually happens — review gates, definition of done, anti-slop rules |
| **DATABASE_SCHEMA.md** | The live, current, actual schema — updated only after a migration is approved AND run |
| **BUILD_PHASES.md** | Phase-by-phase status tracker with done-criteria checklists |
| **tech-stack.md** | Exact tools/libraries/models, confirmed connector coverage tables, rejected approaches |
| **features.md** | Full feature list by layer, trust ladder, non-goals |
| **implementation.md** | Connector build list with status, cost tables, pricing tiers, open validation questions |
