# AI Delivery Governance Platform — Reconciliation Plan

Maps the "Master Orchestrator" spec onto what already exists in this repo, cuts
speculative bulk (YAGNI until there is a paying user), and defines the next thin
increments. This IS the Phase-1/2/3 planning deliverable the master prompt asks
for — anchored to `Delivery-Brain-App-Blueprint-v2.md` and `docs/`, not regenerated.

## 1. Honest status

`delivery-brain` is a working walking skeleton. The master prompt is the same
product vision at ~10x scope. The architectural spine the prompt demands already
exists and is tested (`npm test` green):

| Master-prompt requirement | Already built | Where |
|---|---|---|
| Local-first (never analyze live APIs) | ✅ | `better-sqlite3`, adapters pull → `work_item`/snapshots → metrics read local |
| Hierarchical AI + cheap-vs-reasoning split | ✅ | `src/modelRouter.js`, `docs/model-routing.md` §5a/5b |
| Anti-hallucination / cross-validation | ✅ | two-pass 98% gate, `docs/architecture.md` §gate; schema-at-every-edge |
| Confidence score + evidence on AI output | ✅ | register rows carry `confidence`/`band`/`verify_note`; provenance |
| Connectors (ADO, Jira, Git/Repo, Excel) | ✅ | `src/adapters/*`, Connectors page |
| Scope governance + creep | ✅ | `src/scope.js`, Scope page |
| Release planning + readiness gate | ✅ | `src/deliveryReports.js` `releaseReadiness`, Releases page |
| Traceability lineage (epic→…→release) | ⚠️ partial | `lineage_edge` table + release lineage view; no auto-build/gap detection |
| Status/coverage/exec reports | ✅ | `/reports/*`, Status Reports page |
| Story comments + status | ✅ | live per-story pull, Story Comments page |

## 2. What the spec adds that does NOT yet exist (the real gaps)

Ranked by delivery value, not by how impressive it sounds:

1. **Git↔work-item traceability validation** — commits/PRs linked to stories,
   orphan commits, unreviewed merges, broken lineage links. (Highest unique value;
   `lineage_edge` + repo adapter already there — needs the *rebuild + gap* logic.)
2. **Sprint health engine** — velocity, burndown, WIP, cycle/lead time, aging,
   sprint health score. (Pure math on `work_item` + snapshots; no new source data.)
3. **Scheduled + pausable sync** — currently ingestion is manual. Add scheduler,
   incremental refresh, and "pause refresh for a demo" with countdown.
4. **Forecasting / risk scoring** — trend on snapshots (deterministic first, LLM
   narrative second).
5. **Engineering quality** — tech-debt + code-review (Phase D, planned, unbuilt);
   SonarQube/coverage are connectors behind the existing adapter interface.

## 3. What the spec over-specifies — cut or defer (YAGNI)

The prompt lists 33 named agents, 17 dashboards, GitHub/GitLab/Bitbucket, RBAC,
DR/backup, plugin SDK, NL querying. Building that before a first real user is
speculative scaffolding. Reframe:

- **33 agents → ~6 roles.** The prompt's own hierarchy collapses to: Orchestrator,
  Planner, Executor, Verifier, plus domain *functions* (not standing agents) for
  scope/git/release/sprint. One verifier gate already covers "never trust a single
  model." Adding 33 long-lived agents is cost with no user-visible gain. Add a
  domain function when a real report needs it.
- **17 dashboards → the 6 pages that exist + sprint-health + traceability-gap.**
  Ship a dashboard when someone asks that question repeatedly.
- **6 connectors → keep ADO/Jira/Git/Excel.** GitHub/GitLab/Bitbucket are the same
  adapter interface — add on first customer that uses one. Interface already exists
  (ADR-002) so this is genuinely deferrable at zero architectural cost.
- **RBAC / DR / backup / plugin SDK / NL query → defer to a commercial hardening
  phase.** SQLite file = backup is `cp`. These are real for SaaS, premature for a
  single-tenant local tool. Revisit at "first paying tenant."

Rationale in one line: the spec's *architecture* is already honored; its *breadth*
is a roadmap, not a sprint.

## 4. Lean phased roadmap (extends `docs/build-plan.md`)

Phases A/B/C(partial)/E are done. Recommended order for the gaps:

- **G1 — Traceability engine** (gap #1): `lineage` rebuild service (commit→story,
  PR→story, story→feature→release) + a Traceability dashboard listing broken links.
  Deterministic; LLM only narrates. Data: `lineage_edge` + repo `pullCommits`/`pullPullRequests`.
- **G2 — Sprint health** (gap #2): velocity/burndown/WIP/aging/score from snapshots.
  New deterministic module + Sprint dashboard.
- **G3 — Sync scheduler + demo-pause** (gap #3): interval refresh, incremental,
  pause-with-countdown. Backend timer + a small settings UI.
- **D — Engineering quality** (gap #5): tech-debt + code-review (already planned).
- **Commercial hardening** (only when there's a tenant): auth, RBAC, multi-tenant,
  backup/DR, plugin SDK.

Each phase keeps the existing ritual: plan → approve → build → Opus review → `npm
test` → deliverables (tests, docs, demo). No new stack; grow in place (ADR-001).

## 5. Recommendation

Do NOT rebuild. Pick ONE gap phase above and I'll do it end-to-end (contract →
code → tests → demo → docs) as the next milestone, then pause for review per the
prompt's own methodology. Highest unique value = **G1 Traceability engine**.
