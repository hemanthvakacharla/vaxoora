# ADR-001 — Store and stack

**Status:** accepted · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
The skeleton uses a single JSON file (`src/db.js`). The 14 features add relational
entities (`work_item`, `snapshot`, `lineage_edge`) and queries that JSON handles
badly: snapshot diffing, lineage-gap traversal, cross-reference joins. The blueprint
targets Postgres + pgvector, but that is infra we don't need for a walking skeleton.

## Decision
- Migrate the store to **`better-sqlite3`** at Phase A. One dependency, zero infra,
  synchronous API, real SQL for joins/traversal.
- Keep the app a **single Node ESM service** (no Next.js/turbo monorepo) until the
  UI outgrows a few server-rendered pages. Fable 5 builds the pages in `public/`.
- Defer **Postgres + pgvector** until Dispute similarity search needs vectors
  (Phase G+). Until then, embeddings (if any) are brute-force cosine in SQLite.

## Consequences
- `src/db.js` becomes a thin SQLite layer; register shape is preserved so the gate
  and existing routes don't change.
- Migration path to Postgres later is a store-layer swap, not an app rewrite.
- `ponytail:` JSON → SQLite is the one store migration we take on up front because
  lineage/snapshot queries justify it; Postgres stays deferred.
