# ADR-002 — Integration adapters (Excel / Jira / ADO)

**Status:** accepted · **Date:** 2026-07-05 · **Model:** Opus 4.8 (plan mode)

## Context
Features must ingest work items and comments from Excel, Jira, and Azure DevOps
without the rest of the app branching on source. The master prompt §1 favors live
MCP connectors; some deployments will only have a token or an exported spreadsheet.

## Decision
- One **adapter interface**, three implementations in `src/adapters/`:
  `pullWorkItems({since})`, `pullComments({since})`, and the always-human
  `postComment(...)` / `updateStatus(...)`.
- **Excel adapter ships first** (`exceljs`, column-map → `WorkItem`): offline,
  zero-auth, unblocks every downstream feature without external credentials.
- **Jira / ADO** support two auth paths behind the same interface: REST + token in
  `.env`, or a master-prompt §1 MCP connector. Connector-first; paste/Excel is the
  fallback and the per-run override.
- Reads are autonomous. Any write to a source (comment, status) is always-human,
  gated exactly like outbound email.

## Consequences
- Downstream features depend on `WorkItem` / `Comment` contracts, never on a source.
- Secrets stay in `.env` / a secret manager, never in prompts (master prompt §1b).
- OPEN: exact Jira/ADO field mappings verified against live schemas before Phase A build.
