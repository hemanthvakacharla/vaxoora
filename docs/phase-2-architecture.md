# Phase 2 — System Architecture

**Milestone deliverable. Gate: no Phase-3 planning / no code until approved.**
Expands every architecture view the master prompt lists. Anchors to `docs/architecture.md`,
`docs/data-model.md`, `docs/model-routing.md`, ADR-001/002/003; adds ADR-004/005/006/007.
↩︎ = already realized in code today.

---

## 1. Logical Architecture

Layered, dependencies point inward (clean architecture):

```
┌─────────────────────────────────────────────────────────────┐
│ Presentation      SPA (pages) · REST API · (future) NL query │
├─────────────────────────────────────────────────────────────┤
│ Governance/App    reports · scope · sprint-health · release  │  use-cases
│                   readiness · traceability · meeting-intel    │  (orchestrate)
├─────────────────────────────────────────────────────────────┤
│ AI Orchestration  Orchestrator→Planner→Executor→Verifier      │  ADR-004
│                   + domain functions (scope/git/release/...)  │
├─────────────────────────────────────────────────────────────┤
│ Domain            WorkItem · Baseline · ScopeDelta · Release  │  entities +
│                   · LineageEdge · Comment · Snapshot · Risk   │  invariants
├─────────────────────────────────────────────────────────────┤
│ Integration       Adapter interface (jira/ado/repo/excel/…)   │  ADR-002 ↩︎
├─────────────────────────────────────────────────────────────┤
│ Persistence       Local store (SQLite) + snapshots + telemetry│  ADR-001 ↩︎
└─────────────────────────────────────────────────────────────┘
```

Rule (enforced): governance/metrics read the **local store only**, never a live API.
Sync is the only writer of source data; metrics are pure reads. ↩︎ (already true).

## 2. Physical Architecture

- **Now (single-tenant, local):** one Node process (Express + SPA static), one SQLite
  file, outbound HTTPS to connectors + Anthropic API. No other infra. ↩︎
- **SaaS (commercial phase):** stateless app tier (N replicas) · Postgres (per-tenant
  schema or row-level tenant_id) · object store (raw payloads, backups) · scheduler
  worker(s) · OIDC provider · secrets manager. See ADR-006.

## 3. Deployment Architecture

- **Local/dev:** `npm start`, single binary + file. Cross-platform (Node ESM).
- **Container:** one image (app), env-injected secrets, mounted volume for SQLite (single
  tenant) — 12-factor config.
- **SaaS:** app replicas behind LB · managed Postgres · scheduler as separate deployment ·
  blue/green or rolling; migrations gated in CI. DR in §22.

## 4. AI Architecture

Tiered model routing (↩︎ `src/modelRouter.js`, `docs/model-routing.md`): reasoning models
at decision points, cheap models for repetitive execution, a **separate** verifier model
for every low-cost output. Two-pass gate: Pass-2 may only lower confidence; ≥98% auto-apply,
<90 → human review; external/mutating actions always-human. Every artifact carries
confidence + evidence citations. Anti-hallucination = schema-at-every-edge (a fabricated
field fails validation, not production).

## 5. Multi-Agent Architecture  (ADR-004)

Hierarchy — **not** a flat swarm. The prompt's 33 agents collapse to 4 standing roles +
stateless domain **functions** invoked on demand:

```
User → Chief Orchestrator (reasoning) → Planner → Task Decomposition
     → Execution Coordinator → [domain functions: scope|git|release|sprint|
       traceability|quality|risk|reporting] → Verification Coordinator
     → Validation Layer (schema+metric checks) → Store → Reports
```

A domain function is a prompt+schema+tool bundle, spun up per task, never a persistent
process. New domains are added as functions (extensibility) without new infrastructure.
Cross-validation is mandatory: executor output → verifier of a different tier before accept.

## 6. Security Architecture

Env-only secrets now ↩︎; least-privilege connector tokens; always-human gate on
external/mutating actions ↩︎. Commercial: OIDC SSO, RBAC (persona→dashboard scoping),
tenant isolation, secrets manager, encryption at rest, audit log, PII controls for
comments/meeting text. Threat model + pen-test pre-GA. Details in ADR-006, Phase-1 §12.

## 7. Storage Architecture

Local-first (ADR-001 ↩︎). SQLite now; Postgres at multi-tenant. Entity set in
`docs/data-model.md` ↩︎. Raw connector payloads retained (`raw` column) for audit/replay.
Object store for raw+backups in SaaS.

## 8. Event Architecture

Sync is event-producing: each sync run emits `sync.completed{source,added,changed}` →
triggers metric recompute + `governance.recomputed` → optional Notification agent.
Now: in-process synchronous pipeline (no queue — YAGNI). SaaS: durable queue between
sync worker and metric/notify consumers. Events are also the audit trail seed.

## 9. Plugin Architecture  (ADR-007)

Five extension points, all behind interfaces so core is untouched: **connectors**
(adapter interface ↩︎), **metrics** (register: id→pure fn over store), **reports**
(id→builder), **agents/functions** (prompt+schema bundle), **validation rules**,
**notification channels**. Plugin SDK (packaging, discovery, sandboxing) = commercial phase;
the interfaces exist now so plugins are additive.

## 10. Connector Framework

One interface (ADR-002 ↩︎): `pullWorkItems`, `pullComments`, `postComment` (gated),
`updateStatus` (gated), `isConfigured`. Registered in `src/adapters/index.js`. Features
never branch on source. Add GitHub/GitLab/Bitbucket/Sonar as new modules implementing the
interface — zero core change. Each declares required env + `kind`.

## 11. Data Refresh Architecture  (ADR-005)

Sync modes: **manual · scheduled · incremental · full · snapshot · deferred**. Default
hourly; configurable 15m/30m/1h/2h/6h/12h/24h. Per-source refresh (ADO/Jira/Git/Releases/
Tests only). **Demo-pause:** suspend scheduled sync for 15m/30m/1h with a live countdown;
resume-now. Incremental via `since` watermark per source; snapshot writes `work_item_snapshot`
for trend/silent-growth diff ↩︎. Sync never blocks reads (metrics read last-good state).

## 12. Caching Strategy

The local store **is** the cache of live APIs (local-first). Layer 2: memoize expensive
derived metrics keyed by `(project, last_sync_id)` — invalidated on `sync.completed`. No
external cache infra until multi-node. HTTP: static SPA assets cacheable; API responses
no-store (fresh from local store, already fast).

## 13. Local Storage Strategy

Single SQLite file per install, WAL mode ↩︎. Project-scoped rows (`project_id`) so
multi-project today = multi-tenant seam tomorrow (add `tenant_id`, additive). Snapshots
give offline history + trends. Backup now = copy the file; SaaS = managed Postgres backups.

## 14. Database Design

Entities & relations in `docs/data-model.md` ↩︎ (work_item, work_item_snapshot,
scope_baseline, scope_delta, comment, comment_task, conversation, tech_debt, code_review,
release, release_standard, release_item, lineage_edge, model_call, project, calibration).
Phase-2 additions to design (built in Phase 4): `sync_run`, `sync_schedule`, `metric_cache`,
`sprint_metric` (derived, or computed-on-read), `audit_log`. Derived-on-read (no table):
creep %, timeline-vs-delivery, lineage gaps ↩︎.

## 15. API Design

REST, resource-oriented, JSON, schema-validated at the edge. Existing routes ↩︎
(`/analyze`, `/registers`, `/work-items`, `/projects`, `/baseline`, `/scope/*`,
`/releases/*`, `/reports/*`, `/connectors`, `/ingest/*`, `/repo/*`, comments). Phase-2
additions to spec: `/sync` (POST run, GET status), `/sync/schedule` (GET/PATCH),
`/sync/pause` (POST duration), `/traceability` (GET gaps), `/sprints/:id/health`,
`/risks`, `/forecast`. Errors: 400 config/validation, 404 not-found, 500 unexpected;
consistent `{error}` body ↩︎. Versioning: `/v1` prefix at commercial phase.

## 16. Authentication

Now: none (local single-user). Commercial: OIDC/SSO; session or bearer; no home-grown auth
(build-vs-buy §11). Connector auth is separate (per-source tokens, env/secrets-manager).

## 17. Authorization

Now: single user, full access. Commercial: RBAC — persona→allowed dashboards/actions
(Phase-1 §2 personas map to roles); mutating/external actions additionally always-human ↩︎.
Tenant isolation enforced at the query layer (every read filtered by tenant_id).

## 18. Telemetry

`model_call` table ↩︎ (task, model, tokens_in/out, latency, confidence) — feeds cost
tracking (Phase-1 §10) and the quarterly routing review (model-routing §5c). Add product
telemetry: sync durations, report render p95, auto-apply vs review rates.

## 19. Monitoring

Now: process logs + `/version` health. Commercial: liveness/readiness probes, sync-lag
alert (last successful sync per source), error-rate + p95 dashboards, budget alert on AI
spend from `model_call`.

## 20. Logging

Structured logs (level, event, ids, no secrets/PII in plaintext). Correlate by `sync_run`
id and request id. Audit-relevant events (mutations, always-human approvals) also written
to `audit_log` (commercial). Never log tokens or raw PII.

## 21. Error Recovery

Sync is idempotent + resumable (watermark per source; partial failure retries that source
only, others keep last-good). Metric compute failures are isolated per metric (one bad
metric doesn't blank a dashboard) — mirrors the current per-endpoint try/catch ↩︎. AI
failures degrade gracefully (report shows deterministic numbers even if narrative fails) ↩︎.

## 22. Backup Strategy

Now: SQLite file copy (schedule a snapshot copy pre-sync). Commercial: managed Postgres
automated backups + object-store raw payloads; retention policy per tenant.

## 23. Disaster Recovery

Local: restore from file backup; re-sync from sources rebuilds derived state (sources are
system-of-record, we're a derived store). Commercial: RPO/RTO targets, cross-region backup,
runbook for restore + re-sync. Because sources are authoritative, worst case = re-ingest.

---

## New ADRs (authored this phase)

- **ADR-004** — AI agent hierarchy (4 roles + on-demand domain functions).
- **ADR-005** — Sync & scheduler model (modes, incremental watermark, demo-pause).
- **ADR-006** — Multi-tenancy & RBAC (deferred trigger: first paying tenant).
- **ADR-007** — Plugin SDK boundary (five extension points).

## Phase-2 exit checklist (approve to proceed to Phase 3)

- [ ] Logical/physical/deployment views agreed
- [ ] AI + multi-agent hierarchy (ADR-004) accepted
- [ ] Sync/refresh model + demo-pause (ADR-005) accepted
- [ ] Data-model additions (`sync_run`, `sync_schedule`, `audit_log`, …) accepted
- [ ] API additions accepted
- [ ] Deferred-to-commercial items (auth, RBAC, DR, plugin SDK) confirmed deferred (ADR-006/007)

**On approval:** Phase 3 produces the backlog — epics, features, stories, points,
milestones, sprint plan, dependencies, roadmap — mapping these views to buildable work.
