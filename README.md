# Delivery Brain v3 — walking skeleton

Paste a conversation → Claude runs the §5 analysis → an independent Pass-2 verifier re-checks it →
the 98% gate auto-applies high-confidence items to the registers and queues the rest for one click.
This is Phase 0 of `Delivery-Brain-App-Blueprint-v2.md` (the master prompt is the brain, model
choice lives in one file, verify before trust).

## Setup (Python bootstrap)

`setup/setup.py` is stdlib-only — it checks required software (Node ≥20, npm, git),
installs the project's npm deps, creates `.env`, ensures `data/`, and verifies.

```bash
cd delivery-brain
python3 setup/setup.py            # check -> install -> configure -> verify
python3 setup/setup.py check      # just report prerequisite status
python3 setup/setup.py --install-system   # also try to install missing tools
python3 setup/setup.py --self-test        # unit-check the version logic
```

It reports (not silently installs) missing system runtimes with the exact per-OS
command; pass `--install-system` to attempt them via brew/apt/winget.

## Run

```bash
cd delivery-brain
npm run setup             # checks node/npm/git, installs deps, creates .env, verifies
# put your key in .env  ->  ANTHROPIC_API_KEY=sk-ant-...   (or run `ant auth login`)
npm start                 # http://localhost:3000   (auto-loads .env)
npm test                  # offline: gate + phase A + phase B + project isolation
```

`npm start` uses `--env-file-if-exists=.env`, so the key in `.env` is picked up automatically.
The deterministic features (ingest, baseline, `/scope/creep`, project switching) work with **no key**;
only the LLM endpoints (`/analyze`, `/scope/report`, `/cross-reference`) need one.

## Demo (Northwind Loyalty Platform)

```bash
npm run demo:reset        # wipe the DB
npm run demo:seed         # create the project, ingest 12 stories, lock the 7-item baseline
npm start                 # then paste demo/conversations/*.md into Analyze
npm run demo:seed -- --grow   # re-ingest with LOY-3 expanded -> silent scope growth
```

Full runbook + cast: `demo/README.md`, `../Character-Roster.md`.

## Projects

Multi-project via an **active-project** model: every work item, baseline item, and register row is
scoped to a project. The header dropdown switches the active project; **+ new** creates one. A
Default Project is auto-created so the app works out of the box. Routes: `GET/POST /projects`,
`POST /projects/:id/activate`.

## Shape

| File | Role |
|---|---|
| `prompts/system.md` | the v3 master prompt — the product's brain |
| `prompts/*.md` | analyze, verify, scope-report, crossref passes |
| `src/modelRouter.js` | the ONLY place model IDs live (Blueprint §5) |
| `src/intelligence.js` | analyze → verify → merge (verify may only lower) → gate |
| `src/db.js` | SQLite store (registers, work items, snapshots, baseline, projects) |
| `src/scope.js` | deterministic scope/creep metrics |
| `src/reports.js` | Opus scope-report + cross-reference narratives |
| `src/adapters/` | Excel / Jira / ADO adapter interface (Excel implemented) |
| `server.js` | analyze, registers, ingest, work-items, baseline, scope, projects |
| `public/index.html` | project selector, paste box, confidence badges, review queue, creep readout |
| `demo/` | seed + wipe + sample Excel + conversations |

## The gate (Blueprint §4b)

- **≥98%** and a register type → auto-applied with provenance.
- **90–97%** → applied but flagged (`⚠️ verify`).
- **<90%** → review queue, one click to accept/reject → every correction logs to calibration.
- **Always-human regardless of score:** Jira text and external drafts — produced, never sent.

## Deliberately skipped (add when the skeleton needs it)

- Postgres/pgvector — JSON store instead; add when you need Dispute similarity search or concurrency.
- Next.js/turbo monorepo — one static page instead; add when the UI grows past a few views.
- Jira/Slack/Gmail connectors — `source` is pasted text; add adapters per Blueprint §Phase 2+.
