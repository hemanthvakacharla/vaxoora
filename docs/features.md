# Features (14, deduped from the 17-item request)

Each: inputs → new entities → routes → prompt → build model / runtime model → phase → deps.
All AI output passes the 98% gate; all source-writes and outbound email are always-human.

## F1 — Excel / Jira / ADO ingestion → features & stories  · Phase A
- In: `.xlsx` upload, or Jira/ADO pull (connector-first).
- Entities: `work_item`, `work_item_snapshot`.
- Routes: `POST /ingest/excel`, `POST /ingest/:source` (jira|ado), `GET /work-items`.
- Prompt: `ingest-map.md` (Haiku maps messy columns → WorkItem; Opus judges scope-relevant changes).
- Build: Sonnet 5 · Run: Haiku (map) + Opus (diff). Deps: —.

## F2 — Scope reports + baseline  · Phase B  (F6/7/13 folded in)
- Entities: `scope_baseline`, extend `scope_delta`.
- Routes: `POST /baseline`, `GET /scope/report`, `GET /scope/drift`.
- Prompt: `scope-report.md` — out-of-baseline asks (who/when/size), cumulative creep %, steering items as client decisions.
- Build: Sonnet 5 · Run: Opus 4.8. Deps: F1.

## Scope & creep tracking (F6/F7/F13)  · Phase B
- Silent-growth: diff `work_item_snapshot.description_hash`; a changed baseline story with no `scope_delta` → flag.
- Route: `GET /cross-reference` (asks with no story, silently grown stories, commitments with no ticket).
- Run: Opus 4.8. Deps: F1, F2.

## F4 — Comment triage → run tasks → status + reports  · Phase C
- Entities: `comment`, `comment_task`.
- Routes: `POST /comments/sweep`, `GET /comments`, `POST /comment-task/:id` (resolve).
- Prompt: `comment-triage.md` — per comment: extract action, owner, due; gate each derived task.
- Build: Sonnet 5 · Run: Haiku pre-filter → Opus. Deps: F1.

## F5 — Conversation management (teams / clients)  · Phase C
- Entities: `conversation` (extend existing analyze path).
- Routes: `POST /conversations/sweep`, `GET /conversations`.
- Reuses the existing `analyzeConversation`; adds channel/participant threading + summaries.
- Build: Sonnet 5 · Run: Opus 4.8. Deps: —.

## F15 — Reminders / follow-up engine  · Phase C
- Entities: `reminder` (+ existing `followups`).
- Routes: `GET /reminders/due`, `POST /reminders/:id/nudge` (produces send-ready draft).
- Escalation ladder: gentle → firmer(+cc) → flag-to-human. Send is always-human.
- Build: Sonnet 5 · Run: Sonnet 5. Deps: F4/F5.

## F8 — Tech-debt tracking  · Phase D
- Entities: `tech_debt`.
- Routes: `POST /tech-debt`, `GET /tech-debt`, `POST /tech-debt/classify`.
- Build: Sonnet 5 · Run: Sonnet 5. Deps: F1 (link to work_item).

## F9 — Code reviews  · Phase D
- Entities: `code_review`.
- Routes: `POST /reviews/:pr` (run), `GET /reviews`.
- ADR-003 decides: reuse `/code-review` skill output vs PR-diff Claude call.
- Build: Sonnet 5 · Run: Opus 4.8, escalate Fable 5 on 2nd verify fail. Deps: F1.

## F10 — Release planning  · Phase E
- Entities: `release`.
- Routes: `POST /releases`, `GET /releases`, `PATCH /releases/:id`.
- Build: Sonnet 5 · Run: Opus 4.8. Deps: F1, F2.

## F11 — Release-standards / readiness gate  · Phase E
- Entities: `release_standard`, `release_standard_result`.
- Route: `GET /releases/:id/check` — scope locked? ACs met? open 🔴? sign-offs? release-note draft.
- Build: Sonnet 5 · Run: Opus 4.8. Deps: F10.

## F14 — Email generation (dev / business / stakeholder)  · Phase F
- Entities: `draft`.
- Routes: `POST /drafts` (generate), `GET /drafts`, `POST /drafts/:id/approve`.
- Prompt: `email.md` — audience/channel/tone from Character Roster; never phrase a new ask as agreed. Send always-human.
- Build: Sonnet 5 · Run: Sonnet 5. Deps: registers.

## F16 — Lineage: story↔code↔comment↔feature↔release  · Phase G
- Entities: `lineage_edge`.
- Routes: `POST /lineage/rebuild`, `GET /lineage/verify` (gaps), `GET /lineage/:type/:id`.
- Verify/builder: link-check mechanical (Haiku) + gap reasoning (Opus).
- Build: Sonnet 5 · Run: Haiku + Opus. Deps: F1, F4, F9, F10.

## F17 — Timeline vs delivery tracker  · Phase G
- Derived: planned(target_date) vs actual per work_item/release.
- Route: `GET /timeline`.
- Build: Fable 5 (chart UI) · Run: Opus 4.8 (analytics). Deps: F1, F10.

## F3 — Project tracking views (dashboards, sprint health)  · Phase G
- The UI surface that renders F2/F16/F17 + registers: Dashboard, Scope, Comments, Releases, Lineage, Timeline.
- Build: Fable 5 · Run: Haiku (view summaries). Deps: all.
