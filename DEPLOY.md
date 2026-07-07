# Deploying Vaxoora

Vaxoora is a stateful Node/Express app with a `better-sqlite3` database on disk.
It needs a host that runs a long-lived process with a writable filesystem — **not**
static hosting or serverless (Vercel/Netlify functions won't work: their filesystem
is ephemeral/read-only and native SQLite doesn't fit). **Render** is the easy fit.

## Deploy on Render (Blueprint)

1. Push this repo to GitHub (already done: `hemanthvakacharla/vaxoora`).
2. Go to https://render.com → **New** → **Blueprint** → connect the repo.
   Render reads [`render.yaml`](render.yaml) and creates the `vaxoora` web service.
3. First deploy runs `npm install` (compiles better-sqlite3) then `npm start`.
4. Open the service → **Environment** → set the secrets you use:
   - `ANTHROPIC_API_KEY` (Claude), and/or `OPENAI_API_KEY` (ChatGPT), `DEEPSEEK_API_KEY`.
   - `GITHUB_TOKEN` if you want the repo module to pull commits/PRs via env.
   - The app **boots without any of these** — AI endpoints simply return a clear
     "not configured" error until a key is set. Everything deterministic works.
5. Visit the service URL: `/` is the landing page, `/app` is the product.

## Data persistence

- **Free plan (default):** the filesystem is **ephemeral** — the SQLite DB (users,
  boards, everything) **resets on every restart/redeploy**, and the service sleeps
  after inactivity. Fine for a demo.
- **To persist:** in `render.yaml` switch `plan: free` → `plan: starter`, uncomment
  the `disk:` block, and add `DB_PATH=/var/data/delivery-brain.db`. The app already
  honors `DB_PATH` (see `src/db.js`), so the DB then lives on the mounted disk.

## Notes

- Health check is `/` (public, before the auth gate) — no DB/auth needed to pass.
- `PORT` is provided by Render; the app reads `process.env.PORT`.
- To seed demo data after deploy: run `npm run demo:seed` from the Render shell.
