# Build Plan — phased, multi-agent (Part 2)

Per-phase ritual (Blueprint §6): **Opus 4.8 plans the phase in detail → you approve
→ builders run in parallel (one agent per feature) → Opus 4.8 reviews the diff →
`npm test` → commit → update ADRs if conventions changed.**

Builders route by `docs/model-routing.md` §5a: backend/adapters = Sonnet 5,
UI = Fable 5, fixtures+tests = Haiku 4.5. Agents that mutate files in parallel run
in a git worktree to avoid conflicts. All build against the Phase-A contracts in
`docs/data-model.md`, so a hallucinated field fails validation.

## Phase A — Foundation  (unblocks all)
- SQLite store (`better-sqlite3`), migrations for every entity in `docs/data-model.md`.
- Adapter interface + Excel adapter (`exceljs`). Stub jira/ado behind the same interface.
- `work_item`, `work_item_snapshot`, `lineage_edge`, `model_call` tables.
- Agents: [Sonnet: store+migrations] [Sonnet: excel adapter] [Haiku: fixtures+tests]. Opus reviews the snapshot-diff seam hardest.

## Phase B — Scope engine  (F2, F6/7/13)
- baseline CRUD, scope-delta, creep %, silent-growth diff, `/scope/report`, `/cross-reference`.
- Agents: [Sonnet: scope routes+service] [Sonnet: cross-reference diff] [Haiku: fixtures]. Opus reviews diffing (subtle).

## Phase C — Comms & cadence  (F4, F5, F15)
- comment triage + tasks, conversation threading, reminder/follow-up ladder.
- Agents: [Sonnet: comments] [Sonnet: conversations] [Sonnet: reminders] [Haiku: fixtures]. Opus reviews the gate wiring.

## Phase D — Quality  (F8, F9)
- tech-debt CRUD+classify, code-review runner (ADR-003).
- Agents: [Sonnet: tech-debt] [Sonnet: reviews] [Haiku: fixtures]. Opus reviews review-verdict → always-human path.

## Phase E — Release  (F10, F11)
- release planning, standards, readiness gate + release-note draft.
- Agents: [Sonnet: releases] [Sonnet: readiness gate] [Haiku: fixtures]. Opus reviews the gate.

## Phase F — Communication  (F14)
- email/draft generation per audience; approve step; send always-human.
- Agents: [Sonnet: drafts + email.md] [Haiku: fixtures]. Opus reviews "never phrase a new ask as agreed."

## Phase G — Visibility  (F16, F17, F3)
- lineage rebuild+verify, timeline vs delivery, dashboards.
- Agents: [Sonnet: lineage service] [Fable: dashboards+charts+lineage view] [Opus: timeline analytics] [Haiku: fixtures]. Opus reviews lineage-gap logic.

## How Part 2 launches
Each phase is one Workflow run: a planner agent expands the phase into task-level
detail against these contracts, fans out the builder agents above (worktree
isolation), then an Opus reviewer verifies the diff against this plan and the ADRs
before commit. Phases run in order (A unblocks the rest); features within a phase
run in parallel.
