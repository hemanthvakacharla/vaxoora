# Delivery Brain — Claude Code Instructions

## What this is
A delivery-intelligence app: ingests features/stories from Excel, Jira, and
Azure DevOps; analyzes conversations and comments for commitments, scope creep,
decisions, follow-ups; tracks tech debt, code reviews, releases, and the full
story↔code↔comment↔feature↔release lineage; drafts channel/tone-aware emails and
reminders. Every AI output passes a two-pass verification with a 98% auto-apply
threshold (see `docs/architecture.md` §gate).

## Model discipline
- All model selection lives in `src/modelRouter.js` and `docs/model-routing.md`.
  NEVER hardcode a model string anywhere else.
- Build-time: plans/ADRs by Opus 4.8 in plan mode; UI by Fable 5;
  backend/integrations by Sonnet 5; boilerplate/tests by Haiku 4.5;
  Opus 4.8 reviews before merge. Fable 5 is the escalation valve.
- Planning follows the anti-hallucination protocol (docs/model-routing.md §5d):
  no unverified APIs, unknowns declared, schema-first contracts.

## Architecture rules
- One small Node ESM app (walking skeleton). Grow it in place; do NOT scaffold
  a Next.js/turbo monorepo until the UI outgrows a few pages (ADR-001).
- `prompts/system.md` (the v3 master prompt) is the product's brain. Never
  inline prompts in code — add a file under `prompts/`.
- Every cross-boundary contract (adapter, Claude JSON response, DB row) is a
  typed schema in `docs/data-model.md`. A hallucinated field must fail
  validation, not production.
- Verification gate: Pass 2 may only LOWER confidence. Items ≥98 and not on the
  always-human list auto-apply with provenance; <90 go to the review queue.
  Human corrections always write to the calibration log.

## Domain rules (non-negotiable)
- Never phrase a new client ask as "agreed" in any generated draft/email.
- Every scope classification cites a SOW/baseline item or says why not.
- Follow-up escalation: gentle → firmer → flag-to-human. Never skip a step.
- Drafts/emails match the recipient's channel + style from the Character Roster.
- ALWAYS human-approved, at any score: sending external email/messages,
  posting/editing Jira/ADO, committing scope/dates/budget, deletions.
- Connector-first: pull live state when a connector is up; pasted content is
  the fallback and the override for that run. Never fabricate state.

## Conventions
- Node ESM, `better-sqlite3` store (ADR-001). Zod/JSON-schema at every edge.
- Run `npm test` before declaring done. New architecture decision → an ADR under
  `docs/decisions/`.
- Build order and per-feature ownership: `docs/build-plan.md`.
