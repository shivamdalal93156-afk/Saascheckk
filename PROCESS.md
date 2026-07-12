# SaaSCheck — PROCESS (how we actually build this, no exceptions)

> This file exists because the first build attempt produced silent scope-drift, fake-scaffolded connectors, and a hallucination-prone vague spec. This is the fix. If a rule here gets skipped "just this once," the old failure mode comes back — treat every rule as load-bearing.

## Rule 1 — Every spec sent to Antigravity must be unambiguous
No "poll Datadog cost details" style vagueness. Every connector/feature prompt must include: exact endpoint URLs, exact required params, exact auth headers, exact response fields being parsed. If Hero (or Claude) doesn't know one of these yet, the correct move is "research it first," never "let Antigravity guess a plausible-looking path." A vague spec is not a shortcut — it's how endpoint hallucination happens.

## Rule 2 — request_feedback: true, always, no exceptions
Every implementation plan Antigravity produces must stop for review BEFORE migrations run or code that touches production paths gets written. Approving a plan without reading it line-by-line is exactly how 5 fake-scaffolded connectors and a silent validation bypass shipped last time. Every plan gets read fully, checked against ARCHITECTURE.md and the relevant exact-spec prompt, before approval — every single time, not just for "big" changes.

## Rule 3 — No silent bypass, no silent scope-drift, ever
If Antigravity's plan omits something the prompt asked for, or adds a "TODO: validate later" / "bypass for now" — that gets flagged and sent back before approval, not accepted as a known gap. If a plan silently narrows scope (e.g. builds 3 of 5 requested connectors), the plan must say so explicitly, not just quietly ship less than asked.

## Rule 4 — Definition of "done" is fetch → validate → store → display → verified, not scaffolded
A feature is NOT done if:
- It accepts a credential with no live validation
- It has a UI entry point but no working logic behind it
- It writes to a table that's never actually read anywhere
- It was "tested" only by Antigravity's own claim, with no real query/screenshot/output shown back to Hero

A feature IS done only when Hero (or Claude, reviewing on Hero's behalf) has seen actual real output — a real database row, a real API response, a real number that matches the provider's own dashboard.

## Rule 5 — One phase at a time, per BUILD_PHASES.md
Do not let Antigravity build ahead of the current phase "since it's easy" or "while we're at it." Phase discipline is what prevents 7 half-built connectors existing before the first 3 are proven. If Antigravity proposes doing more than the current phase asks, that gets flagged and trimmed, not accepted as bonus progress.

## Rule 6 — Every schema change updates DATABASE_SCHEMA.md, same day
The moment a migration is approved AND actually run, DATABASE_SCHEMA.md gets updated to match reality. This file must never describe a schema that doesn't exist yet, or omit one that does. This is what stops "I thought we had X column" confusion later.

## Rule 7 — Claude's role vs Antigravity's role, kept distinct
- **Claude:** architecture decisions, exact technical specs, reviewing Antigravity's plans line-by-line before approval, catching vague/hallucination-prone gaps, keeping the canonical docs (ARCHITECTURE.md, tech-stack.md, features.md, implementation.md, DATABASE_SCHEMA.md, BUILD_PHASES.md) accurate and current.
- **Antigravity:** writing the actual code, proposing implementation plans against Claude's exact specs, running approved migrations, reporting real verification output back.
- **Hero:** final approval on every plan before it runs, the person who decides when a phase is genuinely done, owns the product/business decisions (pricing, positioning, what to validate with customers).

Neither AI approves its own migration. Ever.

## Rule 8 — When in doubt, stop and ask — don't assume "helpful" scope expansion
This applies to Antigravity (don't silently add providers, features, or shortcuts not in the current phase's exact spec) and it applies to Claude (don't assume an architecture decision without flagging it to Hero first, as happened earlier in this project's history before the three-plane model was corrected through direct pushback).

## What review actually looks like, step by step
1. Claude writes the exact-spec prompt (Rule 1), references ARCHITECTURE.md and the current BUILD_PHASES.md phase.
2. Hero sends it to Antigravity.
3. Antigravity returns an implementation_plan.md, stops (Rule 2).
4. Hero pastes the plan back to Claude.
5. Claude checks it against the original spec, ARCHITECTURE.md, and Rules 3-4 — flags every gap, vague point, or silent omission, produces a copy-paste-ready correction prompt.
6. Repeat 3-5 until the plan has zero open gaps.
7. Hero approves. Antigravity builds.
8. Antigravity reports real verification output (Rule 4). Hero/Claude confirm it's real, not claimed.
9. DATABASE_SCHEMA.md and BUILD_PHASES.md get updated same day (Rule 6).
10. Move to next item in the current phase, or next phase if current phase is fully done.
