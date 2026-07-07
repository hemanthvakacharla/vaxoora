# Demo — Northwind Loyalty Platform

Fictional engagement: **Meridian Digital** delivering a loyalty platform for **Northwind Retail Co.**
Cast: `../../Character-Roster.md`.

## Files
- `seed.js` — creates the project, writes `loyalty-stories.xlsx` (12 user stories), ingests it, locks the 7-item SOW baseline. Offline, no API key.
- `loyalty-stories.xlsx` — generated Excel you can also re-import via the UI (Analyze page → or `POST /ingest/excel`).
- `conversations/` — four conversations to paste into **Analyze** (needs `ANTHROPIC_API_KEY`):
  1. `01-client-email-margaret.md` — Product Owner: on-track confirmation + casual scope creep (Wallet, SMS, referral link).
  2. `02-business-slack-elena.md` — Marketing: badges + referral engine, trigger phrases ("can we also", "assumed").
  3. `03-stakeholder-email-raj.md` — Sponsor: a firm decision (P1 = contracted scope; extras → Phase 2), a payments-migration risk, QA on critical path.
  4. `04-internal-slack-diego.md` — Internal: LOY-3 silently grew, LOY-4 payments dependency, open Sev-2s.

## Run the demo
```bash
npm run demo:reset      # wipe any prior data
npm run demo:seed       # project + Excel ingest + baseline
npm start               # http://localhost:3000  (loads ANTHROPIC_API_KEY from .env)
```

Then, on the page:
1. **Project selector** (top right) shows *Northwind Loyalty Platform*. Create a second project with **+ new** to show isolation — its registers/work-items are separate.
2. **Registers** panel shows the baseline count and live **creep %** (0% until asks are logged).
3. Paste `conversations/01…` → **Analyze**. Watch the 6-section report: the Wallet/SMS/referral asks classify **🚫 out / ⚠️ gray** with confidence badges; high-confidence items auto-apply, low ones queue in **Review**.
4. Paste `03…` (Raj) → a **📋 Decision** (P1 = contracted scope) and a **⚠️ Risk** (payments migration).
5. Refresh Registers → **creep %** now reflects the logged out-of-baseline asks.
6. Show silent-scope-growth: `npm run demo:seed -- --grow` re-ingests with LOY-3's description expanded → it appears in `/scope/creep` `grown` and `GET /cross-reference`.

## Reset for a clean run
```bash
npm run demo:reset
```
