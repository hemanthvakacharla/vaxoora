# Architecture

## Layers (extends Blueprint §1)

```
UI (public/index.html → grows into per-view pages)
  Dashboard · Scope · Registers · Comments · Releases · Lineage · Timeline
        │ REST
API (server.js + routes/)
  ingest · analyze · scope · comments · conversations · techdebt ·
  reviews · releases · drafts · reminders · lineage · timeline
        │
Intelligence (src/intelligence.js + prompts/)     Integrations (src/adapters/)
  analyze → verify → 98% gate · model router        jira · ado · excel (common iface)
        │
Store (src/db.js → better-sqlite3, ADR-001)
  registers · work_items · snapshots · comments · lineage · calibration
```

## The gate (Blueprint §4b — already built)
`analyze → independent verify (may only lower) → band`:
- **≥98%** and a register type → auto-applied with provenance.
- **90–97%** → applied but flagged (`⚠️ verify`).
- **<90%** → review queue, one human click → correction logs to calibration.
- **Always-human at any score:** source writes (Jira/ADO), outbound email,
  scope/date/budget commitments, deletions.

Every feature routes its AI output through this same gate. New always-human
types: `draft` (email), `code_review` verdicts that trigger a source write,
adapter `postComment`/`updateStatus`.

## Integration layer (ADR-002)
One interface, three adapters, so features never branch on source:
```
pullWorkItems({ since }) -> WorkItem[]
pullComments({ since })  -> Comment[]
postComment(...) / updateStatus(...)   // always-human, gated
```
- **excel** — `exceljs`, column-map to WorkItem. Offline, zero-auth. Ships first.
- **jira / ado** — REST + token in `.env`, or master-prompt §1 MCP connectors.
- Connector-first; paste is fallback and per-run override. Never fabricate state;
  every claim carries its ref (ticket key, thread + date, channel + timestamp).

## Silent-scope-growth detection
`work_item_snapshot` stores `description_hash` per pull. A changed hash on a
baseline story with no matching `scope_delta` = silent growth → raised in the
`Cross-reference` report. This is the subtle diffing logic Opus reviews hardest.

## Lineage graph (F16)
`lineage_edge(from_type, from_id, to_type, to_id, relation, verified)` links
`story ↔ code(PR) ↔ comment ↔ feature ↔ release`. The "builder/verifier" answers:
every client-expected story has a story→feature→release path, and every merged PR
has a PR→story edge. Missing edges surface in the Cross-reference and Release-check
reports.

See `docs/data-model.md` for entity contracts, `docs/model-routing.md` for model
choice per task, `docs/features.md` for per-feature detail, `docs/build-plan.md`
for the phased multi-agent build.
