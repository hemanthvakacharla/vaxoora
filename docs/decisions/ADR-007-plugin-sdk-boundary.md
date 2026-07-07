# ADR-007 — Plugin SDK boundary

**Status:** accepted (interfaces now, SDK deferred) · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
The platform must let users add connectors, metrics, reports, agents, validation rules, and
notification channels "without modifying the core." A full plugin SDK (packaging, discovery,
versioning, sandboxing, marketplace) is a large surface premature before a first user, but the
*extension seams* must exist now or core code calcifies around hardcoded lists.

## Decision
- **Define the five extension points as interfaces today; defer the SDK to the commercial phase.**
  1. **Connectors** — the adapter interface (ADR-002), registered in one place. ✅ exists.
  2. **Metrics** — a registry mapping `id → pure function(store) → number/series`.
  3. **Reports** — a registry mapping `id → builder(store) → report`.
  4. **Agents/functions** — a `(prompt + schema + tools)` bundle registered by id (ADR-004).
  5. **Validation rules** & **notification channels** — registries of `id → fn`.
- Core iterates registries; it never hardcodes the member list. Adding a member = registering,
  not editing core control flow.
- **Deferred (commercial phase):** external packaging/loading, semver compatibility, sandboxing,
  signing, a marketplace.

## Consequences
- Extensibility is real now (in-repo registration) at near-zero cost; the SDK is additive later.
- Sandboxing/untrusted plugins are explicitly out of scope until there's a reason (and a tenant).
- OPEN: registry wiring is implemented in Phase 4 as each subsystem lands (metrics/reports first).
