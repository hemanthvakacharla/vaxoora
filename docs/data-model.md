# Data Model (schema-first contracts)

Store: `better-sqlite3` from Phase A (ADR-001). Types below are the source of
truth — builders implement Zod/JSON-schema against them, so a hallucinated field
fails validation, not production. `confidence`, `band`, `verify_note`,
`auto_applied`, `source_ref` ride on every AI-derived row (existing gate columns).

## Existing (skeleton) — 7 registers
`commitments · scope · decisions · risks · followups · review · calibration`
(see `src/db.js`). `scope` extends into `scope_delta` below.

## Multi-project (active-project model)
```
project    { id, name, client, status, created_at }
app_state  { k, v }   # single row k='active_project' -> project.id
```
Every scoped table carries a `project_id` (work_item, scope_baseline, and the gate registers +
review). Reads/writes default to the active project; switch via `POST /projects/:id/activate`.
A Default Project is auto-created on first access. `calibration`/`model_call`/`lineage_edge` stay global.

## New entities

```
work_item        { id, source(jira|ado|excel), external_key, type(epic|feature|story|task),
                   title, description, status, sprint, assignee, story_points,
                   acceptance_criteria[], parent_id, labels[], updated_at, raw }

work_item_snapshot { id, work_item_id→work_item, captured_at, description_hash, status }
                   # diff description_hash across snapshots → silent scope growth

scope_baseline   { id, item, sow_ref, phase, locked_at }

scope_delta      { id, ask, requester, date, classification(in_baseline|gray|out),
                   size(S|M|L), phase_routing, status, work_item_id? }   # extends `scope`

comment          { id, source, work_item_key, thread_id, author, body, at, status }
comment_task     { id, comment_id→comment, action, owner, due, status, confidence }

conversation     { id, channel, participants[], occurred_at, raw_text, summary,
                   source_ref, embedding? }                              # embedding: Phase G+

tech_debt        { id, title, area, severity(low|med|high), effort(S|M|L),
                   work_item_id?, status, introduced_at, note }

code_review      { id, pr_ref, repo, work_item_key?, reviewer_model, verdict,
                   findings:[{ file, line, severity, summary }], status }

release          { id, name, target_date, scope_locked(bool), status,
                   work_item_ids[], standards:[release_standard_result] }

release_standard { id, name, criterion, required(bool) }
release_standard_result { standard_id, met(bool), evidence }

draft            { id, audience(dev|business|stakeholder), subject, body,
                   status(draft|approved|sent), source_refs[] }          # send = always-human

reminder         { id, item_ref, item_type, owner, due, channel, nudge_step(1|2|3), status }

lineage_edge     { id, from_type, from_id, to_type, to_id,
                   relation(implements|references|links|targets), verified(bool) }
                   # story↔code↔comment↔feature↔release

model_call       { id, task, model, tokens_in, tokens_out, latency_ms, confidence_result }
                   # telemetry for §5c quarterly routing review
```

## Derived (no table — computed on read)
- **Scope creep %** = out-of-baseline `scope_delta` size vs `scope_baseline` size.
- **Timeline vs delivery** = per work_item/release, planned(target_date) vs actual(status→done at).
- **Lineage gaps** = baseline stories with no story→feature→release path; merged PRs with no PR→story edge.

## OPEN QUESTIONS — verify before build
- Jira/ADO auth: REST token vs master-prompt §1 MCP connector? (per-deployment; adapter supports both.)
- Code-review source: reuse the `/code-review` skill output vs a PR-diff Claude call? (ADR-003 decides at Phase D.)
- Embeddings for Dispute: pgvector migration trigger, or SQLite + brute-force cosine until it hurts? (defer to Phase G.)
