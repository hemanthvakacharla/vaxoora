# ADR-006 — Multi-tenancy & RBAC

**Status:** accepted (deferred trigger) · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
The platform is a commercial SaaS target, which needs tenant isolation, SSO, and role-based
access. But there is no paying tenant yet, and the current single-user local tool ships value
without any of it. Building auth/RBAC/multi-tenant now is speculative surface (Phase-1 R5).

## Decision
- **Deferred, with a named trigger: the first paying tenant.** Until then, single-tenant, local.
- **Keep the seam now, build the mechanism later:** all source/derived rows are already
  `project_id`-scoped. Multi-tenant = add an additive `tenant_id` column + query-layer filter;
  no re-modeling.
- **When triggered:** OIDC/SSO (buy, never roll our own auth), RBAC mapping the Phase-1
  personas to allowed dashboards/actions, per-tenant data isolation enforced at the query
  layer, secrets manager, encryption at rest, `audit_log`. Postgres replaces SQLite at this
  point (ADR-001 grow-in-place limit reached).
- Mutating/external actions remain always-human regardless of role.

## Consequences
- Zero auth/RBAC code in the MVP; no architectural debt because the tenant seam exists.
- The store migration (SQLite→Postgres) is the main lift; data model is already portable.
- OPEN: tenant model (schema-per-tenant vs row-level) decided at trigger, from real scale data.
