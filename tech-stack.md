# SaaSCheck — Tech Stack

> Reference doc for AI coding agents (Antigravity etc). Keep this updated whenever a stack decision changes. Do not silently swap any of these without updating this file.

## Core Stack (existing, confirmed)
- **Backend:** Node.js + Express
- **Frontend:** React
- **Database:** Supabase (Postgres)
- **Auth:** Google OAuth (currently debugged — stale mock JWT cookie was root cause of a redirect loop; verify cookie clearing logic on every auth flow change)
- **Design system:** Monochrome (black/white/grey), Inter/Urbanist fonts, concentric orbit visualization on landing page with real AI provider brand icons (orbit animation should use `requestAnimationFrame`-based rotation, not pure CSS animation — CSS caused persistent conflict issues)

## Security (must-fix / must-maintain)
- **Leaked DB connection string** flagged previously — rotate immediately if not already done, and add a pre-commit/secret-scanning check going forward so this can't recur.
- Never log raw API keys (client LLM keys) in plaintext anywhere, including error logs.
- Read-only admin API keys are the primary non-technical client onboarding path (part of the 5-step trust ladder) — enforce read-only scope at the integration layer, don't just trust the client to hand over a read-only key.

## NEW Tier 1B connectors (confirmed via research, not yet built) — coding-platform admin consoles
- **Cursor Business/Enterprise** — "Organizations" admin console gives company-level spend/seat rollups via Cursor's own admin API. Spend/seat only, never prompt text.
- **GitHub Copilot Business/Enterprise** — org-level usage/spend dashboard + policy hierarchy (Enterprise → Org → Team → User). Spend/seat only.
- **Google Antigravity (Organization Plan)** — no API key at all; billed through the client's own Google Cloud project (IAM-role based, e.g. `Agent Platform User` role). Reachable via Google Cloud Billing/Cost Management API, same connector pattern as the existing Azure connector — read-only IAM role grant, not a pasted key.

## Architecture — THREE PLANES (final, validated through direct research — supersedes earlier single-gateway design)

**Plane 1 — Admin-key spend polling.** Read-only API key per provider/tool, aggregate spend/usage only, NEVER prompt text (universal privacy-by-design constraint, confirmed across every provider checked). Zero code change for client. This is what's already built (OpenAI, Anthropic, Vercel).

**Plane 2 — BYOK-native coding agent prompt capture.** LiteLLM gateway (virtual-key mode) issues one virtual key per developer. Developer changes ONE setting (base URL + key) wherever they already point at a provider. Gateway forwards to real provider (same latency, same reliability), logs prompt+completion+tokens+user_id async, non-blocking. This ONLY works cleanly for tools that are BYOK-native by design (see coverage table below) — confirmed, not assumed.

**Plane 3 — Bundled/subscription tools, no key exposed.** No prompt capture possible, full stop. Spend/seat visibility only, via the vendor's own enterprise admin console (e.g. Cursor Organizations, GitHub Copilot Enterprise, Antigravity Organization Plan via Google Cloud Billing). Treat as a Tier 1B-style connector — same admin-console pattern as Bedrock/Azure, NOT a raw pasted key.

## Prompt-Capture Coverage Table (factual, confirmed — do not assume beyond this list)

| Tool | Capturable? | Mechanism |
|---|---|---|
| Direct API calls (client's own code) | YES | Wrap/log directly |
| Claude Code | YES, clean | `ANTHROPIC_BASE_URL` env var + virtual key |
| opencode, Cline, Kilo Code, Roo Code, Aider | YES, clean | BYOK-native by design, same as Claude Code |
| Zed (BYOK mode) | YES, clean | Same |
| Cursor (own AI chat/Composer) | NO — not in v1 | Even BYOK routes through Cursor's own servers first (documented). Local-file-reading (SQLite `state.vscdb`) is a real fallback but reverse-engineered, no official API, breaks on updates without notice — deferred until Plane 2 is validated |
| Antigravity (own AI chat) | NO — not in v1 | No BYOK/API-key path exists in the product at all (confirmed via Google's own developer forum). Local-file-reading (JSONL transcripts + local LanguageServer API) exists but same fragility risk — confirmed broken once already (forced 2.0 update, May 2026, moved all storage paths with zero warning) |
| GitHub Copilot chat | NO | Subscription-only, no BYOK path found |

## Explicitly rejected approaches (tested and ruled out in this conversation)
- **System-level network interception** (root cert on developer's machine, capture all HTTPS traffic) — technically catches everything, but this is corporate-surveillance-grade tooling, not a SaaS integration. Breaks trust with developers, breaks on cert pinning, not pursuing.
- **Synchronous proxy in the live production request path** — couples client's live product uptime/latency to your server. Rejected early, stays rejected.
- **Building a third-party extension for Cursor/Antigravity as a "new" capture method** — confirmed this is NOT a new data-access path, just a different packaging of the same fragile local-file-reading approach. Worth doing later purely for install/distribution UX, not for new access.

## Observability option, still valid
**Langfuse** (OSS, MIT, self-hostable) for trace storage if LiteLLM's own logging isn't sufficient — gives per-user/session metrics API on top of Postgres-adjacent infra.

## Analysis Layer (new — needs building)
- **LLMLingua-2** (Microsoft, OSS) — prompt compressibility scoring.
  - Python-only, no Node port → must run as a **separate Python microservice** (FastAPI), CPU-only container, called via internal HTTP from the Node backend.
  - Use for **diagnostic scoring only** (compressibility %, before/after token diff) — never used to silently rewrite/replace what's sent to the client's live LLM call. Offline/async only.
  - Known failure modes to respect: (1) over-compresses very long prompts unless chunked (~512 tokens/chunk); (2) less reliable on code/structured/precise-numeric content — a likely chunk of this client base's actual prompts, so treat scores on code-heavy prompts as lower-confidence.
- **Embeddings** (text-embedding-3-small or equivalent) — used for:
  - Task-similarity clustering (via **pgvector** on existing Supabase Postgres — no new infra)
  - Loop detection (cosine similarity across consecutive prompts in a session)
- **Haiku-tier LLM call** (cheap model) — used for:
  - Prescriptive prompt rewrite generation (human-readable, not LLMLingua's compressed token output)
  - End-of-session classifier ("did this resolve, or did the user retry without progress") — run once per session, not per message
  - Only fires on the subset flagged by cheap Stage-1 signals, and deduped per task-cluster (one rewrite per cluster, not per prompt instance)

## Explicitly rejected / out of scope for now
- **DSPy** — too heavy a lift for v1 (needs eval dataset), revisit for a more rigorous auto-rewrite feature later.
- **PromptLayer** — prompt-centric not spend-centric, doesn't fit the per-employee cost dashboard need.
- **White-labeling any existing dashboard tool** — value prop is the cross-team, task-normalized analytics layer; no existing tool (Langfuse/Helicone/Portkey) does employee-vs-employee task-normalized comparison natively.
- **%-of-savings pricing infra** — not building attribution/billing logic for this in v1.
- **Real-time nudge (Slack/IDE inline suggestion)** — v2/v3 feature, don't build before Layer 2 (prescriptive reports) is validated with paying users.

## Payments / Billing
- Not yet finalized for SaaSCheck specifically. (Razorpay was used on a prior project, VibeAll — do not assume it carries over without an explicit decision.)

## Infra cost footprint (for context, see costing.md / implementation.md for full numbers)
- LLMLingua-2 VM: ~$20-40/mo (self-hosted, CPU only, scales slowly)
- Embeddings: negligible (~$0.02/1M tokens)
- Haiku-tier calls: main variable cost, gated by the filter funnel — see implementation.md
