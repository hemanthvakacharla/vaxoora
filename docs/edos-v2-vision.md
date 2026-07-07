# EDOS (V2) — vision reconciliation

Maps the "Autonomous Enterprise Delivery Operating System" vision onto V1 and states what
is genuinely new. Companion to `governance-os-vision.md`. Same stance: honor the
architecture, defer the breadth, build the missing seams — never 200 files for 200 agents.

## The reframe that collapses the work

The vision reads as an org chart of hundreds of agents. But an "agent" here is
**data + a prompt + a model tier**, not a class:

    agent = { id, role_prompt, model_tier, subscribes_to[], emits[] }
    run(agent, event) -> { output, evidence, confidence }  // one runtime, N configs

V1 already proves this: `src/orchestrator.js` is a `register()` registry of functions run
through a Planner→Executor→Verifier pipeline. The 200-agent "AI organization" is that same
registry with (a) LLM-tier runners, not only deterministic ones, and (b) an event bus so one
agent's output is another's input. The CEO/CxO hierarchy is a routing + escalation policy over
the registry, not a codebase of executives.

## Already here (do not rebuild)

| Vision ask | V1 |
|---|---|
| AI planning layer (intent→decompose→risk→model→assign→validate) | `orchestrator.js` pipeline |
| Model assignment: Opus=exec, Sonnet=eng, Haiku=automation | `modelRouter.js` + `docs/model-routing.md` — identical tiering |
| Per-agent responsibility + brain | `prompts/*.md` (one file per role) |
| Peer validation, auditable decisions, human oversight | verification gate (98% auto-apply), provenance, always-human list |
| Digital twin (teams/projects/repos/pipelines/releases/risk/compliance) | sync engine + SQLite store + adapters |
| Marketplace / plug-in agents | ADR-007 plugin SDK |
| Connected + Native modes | adapters (connected) + local store (native) already both exist |

## Genuinely new (the whole delta)

1. **Event bus** — the one missing primitive. In-process pub/sub: `emit(event)` → agents
   subscribed to that event type run, their outputs emit downstream events. No Kafka; a Map of
   `eventType → handler[]` over the existing SQLite store is the walking skeleton. Persist events
   to a table so the bus is replayable and auditable.
2. **LLM-tier agent runner** — `orchestrator.js` today only runs deterministic functions. Add a
   runner that takes a role prompt + tier, calls the model via `modelRouter`, and returns
   `{ output, evidence, confidence }` through the *same* `validate()` gate. Now a registry entry
   can be deterministic OR generative, uniformly verified.
3. **Role registry as data** — `agents/*.json` (or a table): id, tier, prompt file, subscribes/emits.
   Enabling an agent = adding a row. This IS the marketplace/plug-in surface. The CxO hierarchy is
   an escalation field on the row (`escalates_to`), not new code.

That is the entire architectural gap between V1 and EDOS. Everything else in the vision is more
*rows* in the registry and more *prompt files* — content, not architecture.

## Lean-cut stance (what NOT to build)

- **Not 200 agent modules.** One runtime, one bus, a registry table. The org chart is seed data.
- **No message broker / microservices / K8s.** ADR-001 grow-in-place holds. In-process bus until a
  real throughput or isolation need names the split. `// ponytail: in-proc bus; broker when multi-node`.
- **No autonomous write-actions past the always-human list.** "AI-operated" still stops at the same
  gate: send email, post to Jira/ADO, commit scope/dates, deletions = human-approved at any score.
  Autonomy applies to *analysis and recommendation*, not irreversible external actions. This is the
  single most important guardrail the vision must inherit unchanged.
- **Learning engine → the calibration log already is one.** Measure acceptance/override rates from it
  before building a separate ML loop. Route-tuning on top of existing metrics, not a new subsystem.
- **CEO/CxO agents → an escalation policy, not 10 Opus daemons.** They run on demand when a decision
  crosses a threshold, not continuously.

## First increment (smallest thing that proves EDOS)

One vertical slice through the new primitives — do NOT fan out the whole org chart:

- `src/eventBus.js` — in-proc pub/sub + `events` table for replay/audit (~40 LOC).
- `src/agentRuntime.js` — generic runner: `(agentDef, event) -> validated artifact` via `modelRouter`
  + existing `validate()`. Reuses the gate; no new verification path.
- `agents/` — 3–4 seed roles as JSON (e.g. Story Writing → Acceptance Criteria → Test Planner →
  Documentation) to demonstrate one event chain end to end.
- One event flow wired: `story.created` → those agents fire in sequence, each output emitting the
  next event, all artifacts landing in the verification queue like every other V1 output.
- `test-phase-v2.js` — assert the chain: emit `story.created`, expect N validated artifacts with
  provenance, expect zero auto-applied external actions.

Ship that, watch one story flow through four agents, then grow the registry role by role. The org
chart is a backlog of rows, not a build.
