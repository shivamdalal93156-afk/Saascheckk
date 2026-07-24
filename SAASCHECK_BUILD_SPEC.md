# SaaSCheck — Next Build Spec

Build only what's in this doc, in order. Each section is self-contained. Don't re-litigate anything here — these are finalized decisions, not discussion points. If something here seems ambiguous once you're in the code, stop and ask, don't assume.

---

## 0. Ground rules (apply to everything below)

- **AI never produces a dollar amount or token count.** All money/token numbers = deterministic math over logged data. AI only classifies (fixed enum) or narrates (schema-constrained, evidence-grounded) already-computed facts.
- **"Verified" requires raw output + a stated confidence level.** Every time you report something as working, state explicitly which of these three it was: (a) real upstream provider call, (b) mock server, (c) directly-seeded DB row with no request actually made. These are different confidence levels — never blur them together or just say "passed."
- **Prompt-optimization AI calls — both the suggestion-crafting call AND the verification test-call — use the platform's own key (config-driven ANALYSIS_PROVIDER, currently Gemini free-tier; DeepSeek supported as alternate) only.** The client's inference key is never touched for either step.
- **Diagnostic only, never live-modifying.** Nothing in this spec ever intercepts, blocks, rewrites, or delays the actual request/response between the developer's tool and the AI provider, except the existing budget-enforcement block (already built, that's an intentional exception, not a precedent for anything else).

---

## 1. LLMLingua-2 — confirm real integration status FIRST

**What's actually proven so far:** the microservice itself (FastAPI, Dockerized, `/compress` endpoint) works in isolation — health check and a real compress call were tested directly.

**What's NOT yet confirmed:** whether `src/services/llmlinguaProcessor.js`'s batch job is actually wired into the NOW-RESTORED live proxy pipeline, picking up real logged prompts and scoring them. It was built before the proxy-endpoint deletion was discovered, so it may have only ever run against manually-seeded test rows, never real traffic.

**Action:**
1. Send one real request through the restored proxy (`/proxy/openai-compatible/*` or `/proxy/anthropic-compatible/*`) so a real row lands in `prompt_logs`.
2. Trigger (or wait for) the LLMLingua batch job and confirm — with raw output — that it picked up that real row, called the microservice, and wrote back `compressibility_score`/`llmlingua_savings_tokens`.
3. If it doesn't pick it up automatically, find and fix the trigger/scheduling gap before moving on — don't just re-test it standalone again.

---

## 2. Repeat-context waste detection — MUST be resistant to reformatting/gaming

**The problem:** a developer might resend fundamentally the same context (the whole codebase, the same chat history) but reformatted differently each turn — different whitespace, reordered, manually summarized, etc. If detection relies only on exact string/hash matching, this either (a) lets someone accidentally or deliberately dodge the waste-detection, or (b) just fails to catch genuine repeated-context waste because the bytes don't match turn-to-turn even though the content is the same.

**Fix — cascade to semantic similarity, same pattern as loop detection:**
- Cheap first pass: exact-prefix hash match (fast, free).
- If that doesn't confirm a match but the content looks suspicious in length/pattern, escalate to embedding cosine-similarity between this turn's context and the previous turn's — same embedding infrastructure already built for loop detection, reused here.
- This applies to: **structural-overhead measurement** and **unused-file-bloat detection** (§3 below) — both need to catch "basically the same content resent" even under reformatting.

**Important — do NOT apply this to "missed-cache-savings":** real provider caching (Anthropic/OpenAI) requires a literal exact-prefix match to actually get a cache discount — that's a hard technical fact from the provider, not something SaaSCheck can be lenient about. If a developer reformats their resent context, it genuinely won't get a real cache discount from the provider either, so `missed-cache-savings` must stay tied to exact/literal matching only. Don't conflate "semantically the same" with "cache-eligible" — they're different numbers for different reasons.

---

## 3. Waste-detection ledger — 5 deterministic signals

Build each of these into a per-session, per-request computation, all in Postgres (no new infra):

1. **Loop waste** — already exists (Jaccard→embeddings), just wire its output into the ledger.
2. **Missed-cache-savings** — `eligible_repeated_prefix_tokens × (uncached_price − cached_price)`, minus cache-write-cost where a write premium applies. Skip sessions with too few turns to have benefited from caching at all (avoids false positives). Exact-match only (see §2).
3. **Discarded-output waste** — if consecutive user prompts have cosine similarity > 0.9, mark the PRIOR assistant completion's OUTPUT tokens as wasted (output is priced 3-5x input — likely the highest-$ bucket, don't skip this one).
4. **Unused-file-bloat** — file/content sent in a prompt but never referenced/edited in the model's response across N turns. **Blocked on confirming the proxy actually captures structured tool-call/file-reference data — check this before building the rest of this signal.** Uses the semantic-fallback approach from §2.
5. **Session-termination-pattern** — loop confirmed + session ends abruptly with no resolution = extra-confident waste flag. Cheap rule-based check, run nightly.

---

## 4. Founder-facing numbers — 3 buckets, never blended into one number

1. **"Waste Detected"** — headline, high-confidence — sum of signals 1, 2, 3, 4, 5 above.
2. **"Structural Overhead"** — informational only, NOT counted as waste — resend that's inherent to the tool being stateless, shown separately so the number is never overclaimed.
3. **"Potential Optimization"** — low-confidence, LLMLingua-2-derived, clearly hedge-labeled ("estimated, not guaranteed").

---

## 5. Cadence

- **Per-request** (live, free, never blocks the request): log tokens, cache fields, prefix hash, tool-call/file data if available.
- **Every 1-2h** (Postgres cron): compute the deterministic ledger (§3), refresh Dashboard.
- **Nightly** (sampled/flagged sessions only): LLMLingua scoring, session-termination check.
- **Weekly** (top-N most expensive/flagged sessions only): AI narrative — strict JSON schema (`{ claim, evidence_row_ids, category_enum, confidence }`), mechanical grounding check against evidence rows, discard anything ungrounded, render founder-facing prose from validated JSON only. Email digest + mirrored in a Dashboard "Insights" section.

---

## 6. Dashboard redesign (build after §3-5 are working, not before)

Replace the current single savings card with, in this order: Total/SaaS/API Spend (unchanged) → **Waste Detected** (new, sub-breakdown tooltip) → **Structural Overhead** (new, calm/informational styling, not red/alarm) → **Potential Optimization** (new, hedge-labeled) → Team Usage chart (unchanged) → Weekly Insights section (new).

---

## 7. Prompt-optimization verification loop (batch/daily path only)

1. Jaccard+embeddings confirm a loop (existing).
2. Platform's own AI (platform analysis key via config-driven ANALYSIS_PROVIDER, currently Gemini free-tier; DeepSeek supported as alternate) crafts a candidate "single better prompt."
3. Test-apply that candidate using the platform's own key (never the client's key), check if it produces an equivalent result to the session's actual eventual resolution, in one shot.
4. Only show the developer a suggestion if verified working. Only possible for sessions that eventually resolved (need ground truth to compare against) — unresolved sessions get no verified suggestion.
5. The separate real-time "I'm stuck" button is unaffected by this — stays unverified/directional, no gate, lower cost, as already built.

---

## 8. Do NOT build in this pass (explicitly parked)

Stripe billing, pgvector clustering, rate-limiting on proxy endpoints, Mistral/GLM real-key testing, real-time Slack alerts. If asked, say these are intentionally out of scope for this build, not forgotten.

---

## 9. Before calling any of this "done"

- Confirm real ANTHROPIC_API_KEY usage for the cache-math verification (currently only mock-tested) — or explicitly confirm with the user this is still being deferred on purpose.
- Confirm unused-file-bloat's data-availability blocker (§3.4) before claiming that signal is complete.
- Show raw output for every claim, state the confidence level (real/mock/seeded) every time, per §0.
