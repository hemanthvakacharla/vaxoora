# Governance OS — vision reconciliation

Maps the "Enterprise AI Delivery Governance Platform" master prompt onto what exists,
states the lean-cut stance, and names the buildable increments. Companion to
`governance-platform-plan.md` (which did the same for the first, smaller vision).

## The architecture it asks for is already here

| Master-prompt architecture ask | Status |
|---|---|
| Adapter pattern / vendor-neutral (ADO + Jira + Git first-class) | ✅ ADR-002 `src/adapters/*` |
| Local-first sync, store everything, incremental/webhook/delta | ✅ ADR-005 sync engine (Postgres is the scale swap, ADR-006) |
| Multi-tenant SaaS + offline local mode | ✅ E11a tenancy + `AUTH_ENABLED` local mode |
| Identity: SSO/OIDC/RBAC/MFA | 🟡 RBAC + session auth built; external IdP (Entra/Okta) is a connector seam |
| Plugin architecture / extensibility | ✅ ADR-007 plugin SDK |
| AI governance: verification, confidence, evidence, hallucination guard | ✅ ADR-004 orchestrator + validation layer |
| Hexagonal / DDD / repository / strategy | ✅ layered domain + adapter + repository already in shape |

## Lean-cut stance (what NOT to build now)

The prompt lists FastAPI, Kafka, OpenSearch, Kubernetes, microservices, and ~40 connectors.
Building that before a paying tenant is speculative infrastructure (Phase-1 R3/R5). Reframe:

- **No microservices / Kafka / K8s / FastAPI rewrite.** ADR-001 grow-in-place holds; the modular
  monolith already separates domain/adapter/store. Split a service only when a real bottleneck names it.
- **Connectors on demand.** GitHub/GitLab/Bitbucket/SonarQube/Snyk/CI all implement the *same*
  adapter interface — add each when a customer uses it, at ~zero architectural cost.
- **Compliance frameworks (SOC2/ISO/HIPAA/…) → evidence-mapping later.** The audit-log + provenance
  seam exists; formal control mapping is a commercial-phase deliverable, not day one.
- **Identity providers → seam now, integration on first tenant that needs it.**

Rationale: the prompt's *architecture* is honored; its *breadth* is a multi-year roadmap.

## Buildable governance domains (on the current stack), by value

1. **Unified Governance Scorecard** (BUILDING NOW) — roll every signal into per-project scores
   (delivery, quality, risk, scope, traceability) + one governance grade, evidence-cited. This is the
   "operating system" surface the prompt centers on. Deterministic; honest when an input is absent.
2. **DORA / DevOps governance** — deployment frequency, lead time, change-failure, MTTR from
   release + pipeline data (partial today; full with a CI/deploy connector). Folded into #1's DevOps panel.
3. **PR & Git governance** — review coverage, PR size, missing reviewers, orphan commits, branch
   standards. Extends the existing repo connector + traceability.
4. **Portfolio / OKR** — programs, objectives, roadmap rollup across projects.
5. **DevSecOps signal ingestion** — SonarQube/Snyk/SBOM/CVE as adapters feeding the quality + security scores.
6. **AI copilot chat** — a conversational surface over the verified governance data (grounded, cited).

## This increment: Governance Scorecard

New `src/governanceScore.js` computes weighted sub-scores from existing modules, an overall grade,
and a best-effort DORA panel — with every score citing its evidence and absent inputs disclosed
(never scored against zero). New `/governance/scorecard` endpoint, a Governance dashboard, and a test.
Built and verified as a workflow, same cadence as M1–M7.
