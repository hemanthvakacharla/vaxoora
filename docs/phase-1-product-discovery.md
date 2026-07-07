# Phase 1 — Product Discovery

**Milestone deliverable. Gate: no Phase-2 architecture and no code until this is approved.**
Reuses `Delivery-Brain-App-Blueprint-v2.md` and `docs/` where those already satisfy a section (marked ↩︎).

---

## 1. Product Vision

An **AI Chief Delivery Officer**: an always-on governance platform that continuously
evaluates the health of software delivery across Azure DevOps, Jira, Git, CI/CD,
releases, and testing — and tells leadership *what is at risk, why, and what to do*,
with every claim backed by source evidence and a confidence score.

Not a dashboard. A decision system. It ingests delivery signals into a local store,
runs deterministic metrics plus verified AI reasoning, and produces executive-grade
governance: scope creep, sprint health, release readiness, traceability, and forecast.

**One-line positioning:** *"Board-level delivery assurance that never hallucinates."*

## 2. Personas

| Persona | Goal | Pain today | Platform value |
|---|---|---|---|
| **Delivery Director / CDO** | Portfolio health at a glance | Status is manual, stale, spun | Live governance + exec report, evidence-cited |
| **Delivery / Project Manager** | Catch risk before it slips | Chasing updates in standups | Sprint health, scope creep, aging alerts |
| **Engineering Manager** | Engineering quality & flow | No link commit↔story↔release | Traceability + code-quality gates |
| **Scrum Master** | Sprint predictability | Burndown lies, WIP hidden | Velocity, WIP, cycle/lead time, health score |
| **Release Manager** | Ship safely | Readiness is a gut call | Deterministic readiness gate + checklist |
| **Client / Stakeholder** | Trust the delivery | Opaque, surprise slippage | Stakeholder report, scope-change ledger |
| **Auditor / Compliance** | Prove traceability | Manual evidence gathering | Full lineage, provenance, audit log |

## 3. Business Goals

1. Reduce time-to-status from hours/week to seconds (self-serve governance).
2. Cut escaped delivery risk — surface slip/creep ≥1 sprint earlier.
3. Provide audit-grade traceability (epic→production) on demand.
4. Become a commercial multi-tenant SaaS with per-seat / per-project pricing.
5. Defensible moat: verified-AI (anti-hallucination) governance, not raw dashboards.

## 4. Success Metrics

- **Product:** ≥1 governance question answered without a human in <5s; ≥90% of AI
  outputs auto-applied at ≥98% confidence; <2% verified-false claims in reports.
- **Delivery outcome:** risks flagged ≥1 sprint before slip in ≥70% of cases;
  traceability completeness ≥95% on releases.
- **Commercial:** activation (first synced project + first report) <30 min;
  weekly-active governance users; logo retention.
- **Engineering:** `npm test` green every milestone; p95 report render <1.5s on local store.

## 5. Functional Requirements (grouped)

Anchored to `docs/features.md` (F1–F17) plus the master-prompt additions.

- **Ingestion & sync:** ADO, Jira, Git/Repo, Excel now; GitHub/GitLab/Bitbucket/Sonar
  later via the same adapter interface. Manual + scheduled + incremental + snapshot
  refresh; **demo-pause with countdown**. ↩︎ adapters exist (ADR-002).
- **Scope governance:** baseline, approved/current/added/removed/delayed/unauthorized
  scope; creep %, silent-growth diff. ↩︎ `src/scope.js`.
- **Sprint health:** velocity, capacity, burndown/up, WIP, cycle/lead time, flow
  efficiency, story aging, blocked, health score. (gap)
- **Git intelligence:** commit↔work-item, PR↔story, branch/commit standards, orphan
  commits, unreviewed merges, stale branches, hotfixes. (gap)
- **Release governance:** readiness gate over stories/PRs/builds/tests/approvals/docs;
  production-readiness score. ↩︎ `releaseReadiness`.
- **Traceability:** epic→feature→story→task→commit→PR→build→release→deploy→test→prod;
  highlight every broken link. ⚠︎ lineage table exists; auto-build/gap = gap.
- **Engineering quality:** coverage, tests, security scan, tech-debt, complexity,
  duplication, arch violations, doc coverage. (Phase D, planned)
- **Reporting:** daily/sprint/project/exec/release/dev/velocity/scope/risk/quality/
  traceability/forecast dashboards; AI summaries; recommended actions with evidence.
  ↩︎ `/reports/*` (subset).
- **Meeting intelligence:** per-meeting summary (done/doing/blockers/risks/comments/
  commits/PRs/scope-changes/action-items+owners+dates). (gap)
- **Governance guarantees:** every metric cites source; every recommendation cites
  evidence; every report carries a confidence score. ↩︎ gate + provenance.

## 6. Non-Functional Requirements

- **Local-first:** analytics never hit live APIs; metrics read the local store only. ↩︎
- **Anti-hallucination:** two-pass verify; Pass-2 may only lower confidence; ≥98%
  auto-apply, <90 → review; always-human list for external/mutating actions. ↩︎
- **Performance:** p95 report <1.5s local; sync incremental to bound API cost.
- **Reliability:** offline analysis; historical snapshots; resumable sync.
- **Security:** no hardcoded secrets; externalized config; least-privilege tokens;
  secrets encrypted at rest (commercial phase). ↩︎ connectors read env only.
- **Extensibility:** connectors/metrics/reports/agents/rules pluggable without core
  edits. ↩︎ adapter interface; plugin SDK = commercial phase.
- **Portability:** cross-platform Node ESM; single-file SQLite. ↩︎ ADR-001.
- **Observability:** `model_call` telemetry, structured logging, error recovery. ↩︎ partial.
- **Multi-tenancy / RBAC / DR:** required for SaaS; deferred to hardening phase (below).

## 7. Risks

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| R1 | AI hallucination in exec reports | High | Two-pass gate, evidence citations, confidence score, cross-validation ↩︎ |
| R2 | Connector API drift (ADO/Jira REST) | High | Schema validation at edge; adapter version pins; `raw` retained ↩︎ |
| R3 | Scope explosion (33 agents/17 dashboards) sinks delivery | High | Collapse to ~6 roles + on-demand functions; ship per-milestone (plan §3) |
| R4 | Model cost | Med | Cheap models for repetitive work, reasoning models only at decision points ↩︎ |
| R5 | Single-tenant→SaaS rework | Med | Keep project-scoped data model now; multi-tenant is an additive column later |
| R6 | Data integrity across syncs | Med | Snapshots + incremental diff + validation pass before metrics |
| R7 | Security (tokens, PII in comments) | High | Env-only secrets now; encryption + RBAC at commercial phase; audit log |

## 8. Architecture Decision Records

Existing: **ADR-001** store & stack (Node ESM + SQLite, grow-in-place), **ADR-002**
integration adapters, **ADR-003** code-review source. New ADRs to author in Phase 2:
- ADR-004 AI agent hierarchy (orchestrator→planner→executor→verifier + domain functions)
- ADR-005 sync/scheduler model (incremental, snapshot, demo-pause)
- ADR-006 multi-tenancy & RBAC (deferred trigger: first paying tenant)
- ADR-007 plugin SDK boundary

## 9. Technology Evaluation

| Concern | Choice | Why (vs alternatives) |
|---|---|---|
| Runtime | Node ESM | Already in place; cross-platform; team velocity ↩︎ |
| Store | SQLite (`better-sqlite3`) | Local-first, zero-ops, snapshots; Postgres at multi-tenant ↩︎ |
| AI | Claude (Opus/Sonnet/Haiku/Fable) tiered | Reasoning vs cost split ↩︎ model-routing |
| API | Express | Present; thin; swap for Fastify only if p95 demands |
| UI | Server-rendered SPA (current) → framework only when pages outgrow it | ADR-001; avoid premature Next.js |
| Charts | Inline SVG (no lib) | CSP-safe, zero-dep; revisit at heavy interactivity |
| Scheduler | Node timers + persisted schedule | No queue infra until multi-node |
| Search/NL query | Deferred; SQLite FTS first, embeddings later | Blueprint §Dispute/Phase G+ |

## 10. Cost Estimates (order-of-magnitude)

- **Build (engineering):** program is 6–12 months at current single-builder cadence;
  each milestone = 1 phase (see §roadmap). Lean cut reaches usable governance in ~4 phases.
- **AI runtime (per project/month):** dominated by report/summary generation; bounded by
  local-first (metrics are free math) + tiered routing + incremental sync. Ballpark:
  low-tens of dollars/project/month at hourly refresh; validate with `model_call` telemetry.
- **Infra:** ~$0 local/single-tenant (SQLite file). SaaS: Postgres + object store +
  compute per tenant — cost model deferred to commercial phase.

## 11. Build vs Buy

| Capability | Decision | Rationale |
|---|---|---|
| Delivery dashboards | **Build** | Verified-AI governance is the moat; off-the-shelf = raw charts |
| Connectors (ADO/Jira/Git) | **Build thin** on vendor REST | Full control of local-first sync; no per-seat 3rd-party fees |
| Code quality signals | **Buy/integrate** (SonarQube/coverage tools) | Don't reimplement static analysis; ingest results |
| Auth/RBAC (SaaS) | **Buy** (OIDC provider) | Never roll your own auth |
| Charting | **Build** (inline SVG) now / **Buy** if interactivity explodes | Zero-dep, CSP-safe today |
| Scheduler/queue | **Build** simple now / **Buy** (queue) at multi-node | YAGNI until scale |

## 12. Security Model

- **Now:** secrets via env only (never stored/committed); tokens least-privilege;
  external/mutating actions always-human-gated ↩︎; `raw` payloads retained for audit.
- **Commercial phase:** OIDC SSO, RBAC (persona→dashboard scoping), per-tenant data
  isolation, secrets encrypted at rest, full audit log, PII handling for comments/meetings,
  data-retention controls. Threat model + pen-test before GA.

## 13. Licensing Considerations

- Dependencies: Express (MIT), better-sqlite3 (MIT), exceljs (MIT), Anthropic SDK —
  all permissive; keep a license inventory in CI (commercial phase).
- Vendor API ToS: ADO/Jira/GitHub REST usage within rate/ToS; store derived data locally
  (allowed) — document per-connector ToS constraints before GA.
- Product license: commercial/proprietary SaaS; OSS components tracked; no copyleft in core.

## 14. Commercial Roadmap

1. **MVP governance (now → ~4 phases):** traceability, sprint health, sync scheduler,
   engineering quality on the existing local-first + verified-AI core. Single-tenant, local.
2. **Design partners:** 1–3 real teams; validate metrics + report value; telemetry-driven.
3. **Commercial hardening:** multi-tenancy, RBAC/SSO, Postgres, backup/DR, plugin SDK,
   billing. Trigger = first paying tenant.
4. **Scale-out:** more connectors (GitHub/GitLab/Bitbucket/Sonar) on demand, NL query,
   forecasting depth, marketplace of plugins.

---

## Phase-1 exit checklist (approve to proceed to Phase 2)

- [ ] Vision, personas, goals, metrics agreed
- [ ] FR/NFR scope agreed (incl. what's deferred to commercial hardening)
- [ ] Risk mitigations accepted
- [ ] New ADRs (004–007) authorized to be written in Phase 2
- [ ] Build-vs-buy + commercial roadmap accepted

**On approval:** Phase 2 (System Architecture) expands each ADR and produces the
logical/physical/deployment/AI/security/data/API designs the master prompt lists,
then Phase 3 backlog/sprint plan, then Phase 4 implementation in milestones — each
gated by review + `npm test` + the deliverables list.
