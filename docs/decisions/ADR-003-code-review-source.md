# ADR-003 — Code-review source (F9)

**Status:** proposed (decide at Phase D) · **Date:** 2026-07-05 · **Model:** Opus 4.8

## Context
F9 tracks code reviews and their verdicts. Two ways to produce a review:
1. Reuse the host **`/code-review` skill** output (already available in this env).
2. A **PR-diff Claude call** inside the app (`code_review` prompt, Opus 4.8).

## Decision (proposed)
- Default to **(2) an in-app PR-diff call** so reviews are first-class rows with
  `confidence` + provenance and flow through the 98% gate like every other feature.
- Allow **(1)** as an import path: if a `/code-review` run already exists, ingest its
  findings into a `code_review` row rather than re-running.
- Any review verdict that would trigger a source write (posting a PR comment,
  changing status) is always-human. Escalate to Fable 5 when verification fails twice.

## Consequences
- `code_review` rows are uniform regardless of origin.
- Confirm at Phase D whether the PR-diff call needs the repo mounted (adapter) or
  works from a pasted diff (paste-fallback, consistent with ADR-002).
