# ADR-005 — Sync & scheduler model

**Status:** accepted · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
Local-first (ADR-001) requires source data be pulled into the store before metrics run.
The platform must refresh on a schedule, support incremental pulls to bound API cost, keep
historical snapshots, and let a presenter freeze data during a live demo.

## Decision
- **Sync modes:** manual · scheduled · incremental · full · snapshot · deferred.
- **Schedule:** default hourly; configurable 15m/30m/1h/2h/6h/12h/24h; per-source refresh
  (ADO/Jira/Git/Releases/Tests independently). Persisted in a `sync_schedule` row.
- **Incremental:** per-source `since` watermark; a run records to `sync_run` (source, mode,
  counts, started/finished, status). Partial failure retries only the failing source; other
  sources keep last-good state.
- **Snapshot:** every sync writes `work_item_snapshot` for trend + silent-growth diff.
- **Demo-pause:** suspend scheduled sync for 15m/30m/1h with a live countdown + resume-now.
  Manual sync still allowed while paused.
- **Reads never block on sync:** metrics read the last successfully-synced state.

## Consequences
- Sync is the single writer of source data; metrics are pure reads (local-first invariant).
- Idempotent + resumable → error recovery is "retry the source," not "rebuild everything."
- No queue/broker until multi-node (in-process pipeline now; ADR-006 revisits at SaaS).
- New tables: `sync_run`, `sync_schedule` (Phase-4 build).
