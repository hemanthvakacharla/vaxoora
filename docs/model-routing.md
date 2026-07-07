# Model Routing (Blueprint §5)

Model IDs live ONLY in `src/modelRouter.js`. This doc is the rationale. Current
IDs (verified against the Claude API skill): `claude-opus-4-8`, `claude-sonnet-5`,
`claude-haiku-4-5-20251001`, `claude-fable-5`.

## Build-time (§5a) — which model builds which feature
| Activity | Model | Why |
|---|---|---|
| Architecture, per-phase plans, ADRs, contracts | **Opus 4.8** (plan mode, §5d) | internally consistent, no invented APIs |
| UI (dashboards, drift/timeline charts, lineage view) | **Fable 5** | design judgment compounds here |
| Backend routes, adapters, gate wiring | **Sonnet 5** | fast, strong on specified TypeScript/JS |
| Migrations, fixtures, Zod schemas, tests, docs | **Haiku 4.5** | cheap, high-volume, low-ambiguity |
| Pre-merge review vs plan + ADRs | **Opus 4.8** | planner audits builders |

Workflow per phase: Opus plans → approve → Sonnet/Haiku/Fable build → Opus reviews → commit.

## Runtime (§5b) — which model powers which feature
| Feature / task | Model | Note |
|---|---|---|
| Conversation analysis, scope drift, cross-reference, timeline analytics | **Opus 4.8** | reasoning core; accuracy is the product |
| Verification Pass 2 | **Opus 4.8** (`verify.md`) | independent re-check; deliberately not cheaper |
| Silent-scope-growth judgment on a changed story | **Opus 4.8** | subtle; consequence-heavy |
| Ingestion field-mapping, register-diff summaries, comment pre-filter, lineage link-check | **Haiku 4.5** | mechanical, big cost lever |
| Comment→task extraction (after Haiku filter), scope classification | **Opus 4.8** | consequence check |
| Tech-debt classification/sizing | **Sonnet 5** | specified, moderate reasoning |
| Code review | **Opus 4.8** | escalate to **Fable 5** on 2nd verification fail |
| Release readiness gate | **Opus 4.8** | scope locked? ACs met? open 🔴? sign-offs? |
| Email/draft generation, reminder/nudge drafts | **Sonnet 5** | tone/channel work; cheap to regenerate |
| Escalation valve | **Fable 5** | any item that fails verification twice, or high-stakes Dispute |

## §5d Anti-hallucination protocol (binding for planning)
1. Ground every claim in official docs fetched this session or code already in the repo.
2. Plan mode first — no edits during planning; output is plan + ADR a human approves.
3. Declare unknowns under "OPEN QUESTIONS — verify before build."
4. Schema-first: every contract is a type in `docs/data-model.md`; a hallucinated field fails validation.
5. Verification is structural, not aspirational — Pass 2 checks against sources, may only lower.

## Maintenance (§5c)
Quarterly, pull the `model_calls` telemetry (to be added Phase A): if Sonnet's
verified accuracy matches Opus on a task, demote it and cut cost; if a Haiku task
keeps landing in the calibration log, promote it. New model → edit `modelRouter.js`
+ one ADR; nothing else changes.
