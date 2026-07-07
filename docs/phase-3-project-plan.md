# Phase 3 — Project Planning

**Milestone deliverable. Gate: Phase-4 implementation starts only on approval, milestone by milestone.**
Backlog for the full governance platform, mapped to Phase-2 architecture. Points = Fibonacci
(relative effort). ↩︎ = already built & tested. Reuses `docs/features.md`, `docs/build-plan.md`.

---

## Epics (portfolio)

| Epic | Title | State | Maps to |
|---|---|---|---|
| E0 | Foundation, store & connectors | ✅ done ↩︎ | Phase A, ADR-001/002 |
| E1 | Scope governance | ✅ done ↩︎ | Phase B, F2/6/7/13 |
| E2 | Release governance & readiness | ✅ done ↩︎ | Phase E, F10/11 |
| E3 | Local-first sync & scheduler | ⬜ gap | ADR-005 |
| E4 | Traceability engine | ⬜ gap (table exists) | F16, ADR-004 |
| E5 | Sprint health engine | ⬜ gap | F3 |
| E6 | Engineering quality | ⬜ planned | Phase D, F8/9 |
| E7 | Risk & forecasting | ⬜ gap | F17 |
| E8 | Reporting & executive dashboards | 🟡 partial ↩︎ | Phase G, F3 |
| E9 | Meeting intelligence | ⬜ gap | F4/5 comms |
| E10 | AI orchestration hardening | 🟡 partial ↩︎ | ADR-004 |
| E11 | Commercial hardening (auth/RBAC/multi-tenant/DR/plugin SDK) | ⬜ deferred | ADR-006/007 |

---

## Backlog — features & stories (points)

### E3 — Local-first sync & scheduler  (ADR-005)  · ~34 pts
- **F-E3.1 Sync run engine** — `sync_run` table, per-source watermark, incremental+full. `[8]`
  - S: pull incremental since watermark, record counts/status `[5]`
  - S: partial-failure isolates one source, others keep last-good `[3]`
- **F-E3.2 Scheduler** — persisted `sync_schedule`, intervals 15m–24h, per-source `[8]`
- **F-E3.3 Demo-pause** — pause 15/30/60m + countdown + resume-now `[5]`
- **F-E3.4 Sync UI** — status panel, per-source refresh buttons, schedule settings `[8]`
- **F-E3.5 Snapshot on sync** — write `work_item_snapshot` each run (extends ↩︎) `[3]`
- Deps: E0 ✅. Blocks: trend/forecast (E7), accurate sprint history (E5).

### E4 — Traceability engine  · ~34 pts
- **F-E4.1 Lineage build service** — commit→story, PR→story, story→feature→release from
  `repo.pullCommits/pullPullRequests` + work items → `lineage_edge` `[13]`
- **F-E4.2 Gap detection** — baseline stories with no story→feature→release path; merged PRs
  with no PR→story edge; orphan commits `[8]`
- **F-E4.3 `/traceability` API** — chain per release + broken-link list `[5]`
- **F-E4.4 Traceability dashboard** — chain view + broken-link table (extends lineage view ↩︎) `[8]`
- Deps: E0 ✅, repo connector ✅. Highest unique value (governance plan §5).

### E5 — Sprint health engine  · ~29 pts
- **F-E5.1 Metrics module** — velocity, capacity, burndown/up, WIP, cycle/lead time, flow
  efficiency, story aging, blocked, health score (pure math on work_item + snapshots) `[13]`
- **F-E5.2 `/sprints/:id/health` API** `[5]`
- **F-E5.3 Sprint dashboard** — charts (inline SVG) + health score `[8]`
- **F-E5.4 Aging/blocked alerts** — surface to Risk (E7) `[3]`
- Deps: E3 (accurate history improves trends) — buildable on current data, sharper after E3.

### E6 — Engineering quality  (Phase D)  · ~29 pts
- **F-E6.1 Tech-debt CRUD + classify** `[8]`
- **F-E6.2 Code-review runner** (ADR-003) `[8]`
- **F-E6.3 Quality connectors** — SonarQube/coverage ingest via adapter interface `[8]`
- **F-E6.4 Quality dashboard** — coverage/debt/complexity/duplication/violations `[5]`
- Deps: E0 ✅, connector framework ✅.

### E7 — Risk & forecasting  · ~24 pts
- **F-E7.1 Risk scoring** — deterministic rules over creep/aging/blocked/readiness `[8]`
- **F-E7.2 Forecast** — trend on snapshots (velocity→completion date) `[8]`
- **F-E7.3 Risk + forecast dashboards** `[5]`
- **F-E7.4 Root-cause narrative** — LLM over cited signals, verified `[3]`
- Deps: E3 (snapshots), E5 (velocity).

### E8 — Reporting & executive dashboards  · ~21 pts (🟡 subset ↩︎)
- **F-E8.1 Report registry** (ADR-007 metrics/reports plugin seam) `[5]`
- **F-E8.2 Executive + client scope-change dashboards** `[8]`
- **F-E8.3 Daily delivery report + AI summary w/ evidence + confidence** `[5]`
- **F-E8.4 Recommended-actions block** (cited) `[3]`
- Deps: E4/E5/E7 feed content; core reporting ✅.

### E9 — Meeting intelligence  · ~16 pts
- **F-E9.1 Meeting summary builder** — done/doing/blockers/risks/comments/commits/PRs/
  scope-changes/action-items+owners+dates, verified `[13]`
- **F-E9.2 Meeting dashboard** `[3]`
- Deps: E4 (commits/PRs), E1 (scope changes), comments ✅.

### E10 — AI orchestration hardening  (ADR-004)  · ~21 pts (🟡 gate ↩︎)
- **F-E10.1 Orchestrator/planner/executor/verifier wiring** as reusable pipeline `[8]`
- **F-E10.2 Domain-function registry** (prompt+schema bundles) `[5]`
- **F-E10.3 Validation layer** — schema+metric checks before accept `[5]`
- **F-E10.4 Confidence+evidence on every artifact** (extend ↩︎) `[3]`
- Deps: verification gate ✅; formalizes it.

### E11 — Commercial hardening  (deferred, ADR-006/007)  · ~55 pts
- OIDC/SSO `[13]` · RBAC `[13]` · SQLite→Postgres + tenant_id `[13]` · backup/DR `[8]` ·
  plugin SDK packaging/sandbox `[8]`. **Trigger: first paying tenant.** Not scheduled below.

---

## Milestones & sprint plan

Two-week sprints, one builder cadence (Phase-2 §AI does the fan-out). Order = dependency +
value (governance plan). E0–E2 already shipped.

| Milestone | Sprint(s) | Scope | Exit |
|---|---|---|---|
| **M1 Traceability** | S1 | E4 (F-E4.1→4.4) | broken-link detection live + dashboard; tests; demo |
| **M2 Sync loop** | S2 | E3 (F-E3.1→3.5) | scheduled+incremental sync + demo-pause; tests; demo |
| **M3 Sprint health** | S3 | E5 | velocity/WIP/aging/score + dashboard; tests; demo |
| **M4 Risk & forecast** | S4 | E7 | risk score + forecast + dashboards; tests; demo |
| **M5 Eng quality** | S5 | E6 | tech-debt + code-review + quality dashboard; tests; demo |
| **M6 Reporting depth** | S6 | E8 + E9 | exec/scope-change/meeting reports w/ evidence; tests; demo |
| **M7 Orchestration** | S7 | E10 | formal orchestrator pipeline + validation layer; tests |
| **M8+ Commercial** | — | E11 | triggered by first paying tenant, not date |

Each milestone runs the Phase-2 ritual: planner expands → builders fan out (worktree
isolation) → Opus review → `npm test` → deliverables (Phase-1 list: tests, docs, demo,
release notes). Pause + self-review before the next.

## Dependencies (critical path)

```
E0✅ ─┬─ E4 (M1) ──┬─ E9 (M6)
      ├─ E3 (M2) ──┼─ E5 (M3) ── E7 (M4) ── E8 (M6)
      ├─ E1✅ ─────┘            │
      ├─ E2✅ ──────────────────┘
      ├─ E6 (M5, parallelizable, only needs E0)
      └─ E10 (M7, formalizes existing gate)
E11 gated on business trigger, off critical path.
```

## Risks (delivery)

| # | Risk | Mitigation |
|---|---|---|
| DR1 | Connector schema drift breaks lineage build | Schema-validate at edge; retain `raw`; adapter pins (R2) |
| DR2 | Metric correctness (velocity/creep) disputed | Deterministic + unit-tested; every number cites source rows |
| DR3 | Scope creep of the program itself | Milestone gates + deferred E11; ship value each M |
| DR4 | AI narrative drift | Two-pass gate + evidence + confidence on every report (R1) |
| DR5 | Demo-pause misconfig hides staleness | Countdown + "last synced" always visible |

## Development roadmap (sequenced)

MVP governance = **M1–M4** (traceability, sync, sprint health, risk/forecast) on the
existing local-first + verified-AI core → design-partner ready. **M5–M7** deepen quality,
reporting, orchestration. **M8+** commercial hardening on business trigger.

## Phase-3 exit checklist (approve to start Phase 4 / M1)

- [ ] Epic set + priorities agreed
- [ ] Milestone order (M1 Traceability first) agreed
- [ ] Story points / sizing sane enough to sequence
- [ ] E11 confirmed deferred (business-triggered)
- [ ] Green-light **M1** as the first implementation milestone

**On approval:** Phase 4 begins with M1 — I plan M1 to task detail, build it end-to-end
(contract → code → tests → demo → docs → release notes), run `npm test`, then pause for review.
