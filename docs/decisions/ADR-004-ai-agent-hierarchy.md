# ADR-004 — AI agent hierarchy

**Status:** accepted · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
The master prompt names 33 AI agents and forbids a flat swarm ("Never allow all agents
to operate independently"). Standing up 33 long-lived processes is cost and operational
surface with no user-visible gain, and contradicts the prompt's own hierarchy diagram.

## Decision
- **Four standing roles** form the reasoning spine: Chief Orchestrator (strongest model)
  → Planner → Execution Coordinator → Verification Coordinator.
- Every other "agent" is a **stateless domain function** — a `(prompt + schema + tools)`
  bundle invoked on demand (scope, git, release, sprint, traceability, quality, risk,
  reporting, …). No persistent process; spun up per task, torn down after.
- **Cross-validation is mandatory:** any output from a cheap/execution tier is verified by
  a different-tier model before it is accepted (Verification Coordinator + Validation Layer).
- Routing follows `docs/model-routing.md`: reasoning models at decision points, cheap models
  for repetitive execution.

## Consequences
- The 33 agents map onto ~6 roles + N functions; adding a domain = adding a function bundle,
  no new infrastructure (extensibility, ADR-007).
- Single-model trust is impossible by construction (every low-cost output is re-verified).
- Orchestration is deterministic where control flow matters (loops/fan-out scripted), model
  reasoning only at genuine decision points.
- OPEN: per-function model tier tuned from `model_call` telemetry after first real runs.
