import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { analyzeConversation } from "./src/intelligence.js";
import {
  load, apply, resolveReview, upsertWorkItem, snapshotWorkItem, listWorkItems, addBaselineItem, listBaseline, removeBaselineItem,
  listProjects, createProject, getActiveProject, setActiveProject,
  createRelease, listReleases, getRelease, updateRelease, addReleaseItem, removeReleaseItem, addStandard, setStandardMet,
  listSyncRuns, getSchedule, setSchedule, pauseSync, resumeSync,
  addTechDebt, listTechDebt, updateTechDebt, removeTechDebt, addCodeReview, listCodeReviews, setQualityMetrics, getQualityMetrics,
} from "./src/db.js";
import { qualitySummary } from "./src/quality.js";
import { runSync, startScheduler } from "./src/sync.js";
import { getAdapter, listConnectors } from "./src/adapters/index.js";
import { listScopeDeltas, listGrownWorkItems, computeCreep } from "./src/scope.js";
import { coverageBySprint, coverageByFeature, statusRollup, releaseReadiness } from "./src/deliveryReports.js";
import { scopeReport, crossReference, progressReport, releaseNote, riskNarrative, executiveNarrative, meetingNarrative, copilotAnswer } from "./src/reports.js";
import { buildContext, answerFromContext } from "./src/copilot.js";
import { executiveSummary, meetingSummary } from "./src/govReports.js";
import { buildTraceability } from "./src/traceability.js";
import { governanceScorecard } from "./src/governanceScore.js";
import { allSprintHealth, sprintHealth } from "./src/sprintHealth.js";
import { riskAssessment, forecast } from "./src/riskForecast.js";
import { getFunctions, orchestrate } from "./src/orchestrator.js";
import { attachUser, requireAuth, requireRole, registerTenantAdmin, login, logout, AUTH_ENABLED } from "./src/auth.js";
import { createBackup, listBackups, pruneBackups, restoreInstructions } from "./src/backup.js";
import { loadPlugins, listPlugins } from "./src/plugins.js";
import { gitGovernance } from "./src/gitGovernance.js";
import * as agentRegistry from "./src/agentRegistry.js";
import { emit } from "./src/eventBus.js";
import { listEvents, listAgentRuns, getWorkItem } from "./src/db.js";
import * as alm from "./src/alm.js";
import * as repos from "./src/repos.js";
import * as llm from "./src/llm.js";
import { getSetting, setSetting } from "./src/db.js";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url)));

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(attachUser);
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "public");
app.use(express.static(PUBLIC, { index: false }));
// Public pages (before the auth gate): marketing landing at /, the product app at /app.
app.get("/", (_req, res) => res.sendFile(join(PUBLIC, "landing.html")));
app.get("/app", (_req, res) => res.sendFile(join(PUBLIC, "index.html")));

app.get("/version", (_req, res) => res.json({ name: pkg.name, version: pkg.version }));

// --- Auth (public routes; RBAC no-ops when AUTH_ENABLED is false) ---
app.post("/auth/register", (req, res) => { try { res.json(registerTenantAdmin(req.body || {})); } catch (e) { res.status(400).json({ error: String(e.message || e) }); } });
app.post("/auth/login", (req, res) => { try { res.json(login(req.body || {})); } catch (e) { res.status(401).json({ error: String(e.message || e) }); } });
app.post("/auth/logout", (req, res) => { const t = (req.headers.authorization || "").replace(/^Bearer\s+/i, ""); logout(t); res.json({ ok: true }); });
app.get("/auth/me", (req, res) => res.json({ authEnabled: AUTH_ENABLED(), user: req.user || null }));

// Auth gate: when AUTH_ENABLED, every data route below requires a valid session (reads included).
// No-op when auth is off; /version, /auth/*, and static assets are registered above and stay public.
app.use(requireAuth);

// --- AI Copilot ---
app.post("/copilot", async (req, res) => {
  const q = (req.body?.question || "").trim();
  if (!q) return res.status(400).json({ error: "question is required" });
  try {
    const facts = await buildContext();
    const grounded = answerFromContext(q, facts);
    // Operational/navigational asks route deterministically — the LLM adds nothing and could misdirect.
    if (!grounded.action && process.env.ANTHROPIC_API_KEY) {
      try { const text = await copilotAnswer(q, facts); return res.json({ answer: text, evidence: grounded.evidence, confidence: grounded.confidence, source: "ai", facts }); }
      catch (e) { return res.json({ ...grounded, facts, note: "LLM unavailable — grounded answer" }); }
    }
    return res.json({ ...grounded, facts });
  } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
});

app.post("/analyze", requireRole("manager"), async (req, res) => {
  const { text, source } = req.body || {};
  if (!text?.trim()) return res.status(400).json({ error: "text is required" });
  try {
    const { report, items } = await analyzeConversation(text, source || "pasted");
    apply(report, items, source || "pasted");
    res.json({ report, items });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/registers", (_req, res) => res.json(load()));

app.post("/review/:id", (req, res) => {
  const { action, correction } = req.body || {};
  const db = resolveReview(req.params.id, action, correction);
  if (!db) return res.status(404).json({ error: "review item not found" });
  res.json(db);
});

app.post("/ingest/excel", async (req, res) => {
  const { path } = req.body || {};
  if (!path) return res.status(400).json({ error: "path is required" });
  try {
    const rows = await getAdapter("excel").pullWorkItems({ path });
    const added = [], changed = [];
    for (const row of rows) {
      const wi = upsertWorkItem(row);
      const snap = snapshotWorkItem(wi.id);
      if (snap.isFirst) added.push(wi.external_key);
      else if (snap.changed) changed.push(wi.external_key); // silent scope growth
    }
    res.json({ imported: rows.length, added, changed });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/work-items", (_req, res) => res.json(listWorkItems()));

// --- Projects (active-project model) ---
app.get("/projects", (_req, res) => res.json({ projects: listProjects(), active: getActiveProject() }));
app.post("/projects", requireRole("manager"), (req, res) => {
  const { name, client } = req.body || {};
  if (!name) return res.status(400).json({ error: "name is required" });
  res.json(createProject({ name, client }));
});
app.post("/projects/:id/activate", requireRole("manager"), (req, res) => {
  const p = setActiveProject(req.params.id);
  if (!p) return res.status(404).json({ error: "project not found" });
  res.json(p);
});

app.get("/baseline", (_req, res) => res.json(listBaseline()));

app.post("/baseline", requireRole("manager"), (req, res) => {
  const { item, sow_ref, phase } = req.body || {};
  if (!item) return res.status(400).json({ error: "item is required" });
  res.json(addBaselineItem({ item, sow_ref, phase }));
});

app.delete("/baseline/:id", requireRole("manager"), (req, res) => {
  if (!removeBaselineItem(req.params.id)) return res.status(404).json({ error: "baseline item not found" });
  res.json({ ok: true });
});

app.get("/scope/creep", (_req, res) => res.json(computeCreep()));

app.get("/scope/report", async (_req, res) => {
  try {
    const text = await scopeReport({ baseline: listBaseline(), scopeDeltas: listScopeDeltas(), grown: listGrownWorkItems(), creep: computeCreep() });
    res.json({ report: text });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/cross-reference", async (_req, res) => {
  try {
    const text = await crossReference({ workItems: listWorkItems(), baseline: listBaseline(), scopeDeltas: listScopeDeltas(), grown: listGrownWorkItems(), registers: load() });
    res.json({ report: text });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

// --- Releases (Phase E) ---
app.get("/releases", (_req, res) => res.json(listReleases()));

app.post("/releases", requireRole("manager"), (req, res) => {
  const { name, target_date, notes } = req.body || {};
  if (!name) return res.status(400).json({ error: "name is required" });
  res.json(createRelease({ name, target_date, notes }));
});

app.get("/releases/:id", (req, res) => {
  const r = getRelease(req.params.id);
  if (!r) return res.status(404).json({ error: "release not found" });
  res.json(r);
});

app.patch("/releases/:id", requireRole("manager"), (req, res) => {
  const r = updateRelease(req.params.id, req.body || {});
  if (!r) return res.status(404).json({ error: "release not found" });
  res.json(r);
});

app.post("/releases/:id/items", requireRole("manager"), (req, res) => {
  const { work_item_id } = req.body || {};
  if (!work_item_id) return res.status(400).json({ error: "work_item_id is required" });
  res.json(addReleaseItem(req.params.id, work_item_id));
});

app.delete("/releases/:id/items/:wid", requireRole("manager"), (req, res) => {
  if (!removeReleaseItem(req.params.id, req.params.wid)) return res.status(404).json({ error: "release item not found" });
  res.json({ ok: true });
});

app.post("/releases/:id/standards", requireRole("manager"), (req, res) => {
  const { criterion, required } = req.body || {};
  if (!criterion) return res.status(400).json({ error: "criterion is required" });
  res.json(addStandard(req.params.id, { criterion, required }));
});

app.patch("/standards/:id", (req, res) => {
  const s = setStandardMet(req.params.id, req.body || {});
  if (!s) return res.status(404).json({ error: "standard not found" });
  res.json(s);
});

app.get("/releases/:id/check", async (req, res) => {
  const readiness = releaseReadiness(req.params.id);
  if (!readiness) return res.status(404).json({ error: "release not found" });
  if (!req.query.note) return res.json(readiness);
  try {
    const note = await releaseNote(readiness);
    res.json({ ...readiness, note });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

// --- Delivery reports ---
app.get("/reports/coverage", (_req, res) => res.json({ by_sprint: coverageBySprint(), by_feature: coverageByFeature() }));

app.get("/reports/status", (_req, res) => res.json(statusRollup()));

app.get("/reports/progress", async (_req, res) => {
  try {
    const text = await progressReport({ coverage: coverageBySprint(), status: statusRollup(), risks: load().risks });
    res.json({ report: text });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

// --- Sprint health (M3) ---
app.get("/sprints/health", (_req, res) => res.json(allSprintHealth()));
app.get("/sprints/:sprint/health", (req, res) => { const h = sprintHealth(req.params.sprint); res.json(h); });

// --- Traceability (M1) ---
app.get("/traceability", async (_req, res) => {
  try { res.json(await buildTraceability()); }
  catch (e) { res.status(500).json({ error: String(e.message || e) }); }
});

// --- Risk & forecast (M4) ---
app.get("/risk", (_req, res) => res.json(riskAssessment()));
app.get("/forecast", (_req, res) => res.json(forecast()));
app.get("/risk/narrative", async (_req, res) => {
  try {
    const text = await riskNarrative({ assessment: riskAssessment(), forecast: forecast() });
    res.json({ report: text });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

// --- Connectors ---
app.get("/connectors", (_req, res) => res.json(listConnectors()));

// --- LLM provider selection (Claude / ChatGPT / DeepSeek). Global setting, persisted in app_state. ---
app.get("/settings/llm", (_req, res) => res.json(llm.providerStatus()));
app.post("/settings/llm", requireRole("manager"), (req, res) => {
  try { const p = llm.setProvider(req.body?.provider); setSetting("llm_provider", p); res.json(llm.providerStatus()); }
  catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});

// Repo analysis: pull commits / PRs live from ADO Git or local `git log` (repo adapter).
app.get("/repo/commits", async (req, res) => {
  try { res.json(await getAdapter("repo").pullCommits({ since: req.query.since })); }
  catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});
app.get("/repo/pull-requests", async (_req, res) => {
  try { res.json(await getAdapter("repo").pullPullRequests()); }
  catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});

// --- Repo module (Azure-Repos-like GitHub-link wrapper). Per-project connection; token never returned. ---
const repoErr = (res, e) => res.status(400).json({ error: String(e.message || e) });
app.get("/repos", (_req, res) => res.json(repos.status()));
app.post("/repos/connect", requireRole("manager"), (req, res) => { try { res.json(repos.connect(req.body || {})); } catch (e) { repoErr(res, e); } });
app.delete("/repos/connect", requireRole("manager"), (_req, res) => res.json({ ok: repos.disconnect() }));
app.get("/repos/commits", async (req, res) => { try { res.json(await repos.commits({ since: req.query.since })); } catch (e) { repoErr(res, e); } });
app.get("/repos/pulls", async (_req, res) => { try { res.json(await repos.pulls()); } catch (e) { repoErr(res, e); } });
app.get("/repos/branches", async (_req, res) => { try { res.json(await repos.branches()); } catch (e) { repoErr(res, e); } });
app.post("/repos/pulls", requireRole("manager"), async (req, res) => { try { res.json(await repos.createPR(req.body || {})); } catch (e) { repoErr(res, e); } });

// Comments for one story: pulled live from its own connector (jira/ado). Excel/repo items have none.
app.get("/work-items/:key/comments", async (req, res) => {
  const wi = listWorkItems().find((w) => w.external_key === req.params.key);
  if (!wi) return res.status(404).json({ error: "work item not found" });
  if (!["jira", "ado"].includes(wi.source)) return res.json({ status: wi.status, comments: [], note: `${wi.source} has no comments API` });
  try {
    const all = await getAdapter(wi.source).pullComments({});
    res.json({ status: wi.status, comments: all.filter((c) => c.work_item_key === req.params.key) });
  } catch (e) {
    res.status(400).json({ status: wi.status, comments: [], error: String(e.message || e) });
  }
});

app.post("/ingest/:source", async (req, res) => {
  const { source } = req.params;
  if (!["jira", "ado"].includes(source)) return res.status(400).json({ error: `unsupported ingest source: ${source}` });
  try {
    const rows = await getAdapter(source).pullWorkItems(req.body || {});
    const added = [], changed = [];
    for (const row of rows) {
      const wi = upsertWorkItem(row);
      const snap = snapshotWorkItem(wi.id);
      if (snap.isFirst) added.push(wi.external_key);
      else if (snap.changed) changed.push(wi.external_key);
    }
    res.json({ imported: rows.length, added, changed });
  } catch (e) {
    const message = String(e.message || e);
    res.status(message.includes("not configured") ? 400 : 500).json({ error: message });
  }
});

// --- Sync (M2) ---
app.post("/sync", requireRole("manager"), async (req, res) => { try { res.json(await runSync(req.body || {})); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.get("/sync/runs", (_req, res) => res.json(listSyncRuns()));
app.get("/sync/schedule", (_req, res) => res.json(getSchedule()));
app.patch("/sync/schedule", requireRole("manager"), (req, res) => res.json(setSchedule(req.body || {})));
app.post("/sync/pause", requireRole("manager"), (req, res) => { const m = Number(req.body?.minutes); if (!m) return res.status(400).json({ error: "minutes is required" }); res.json(pauseSync(m)); });
app.post("/sync/resume", requireRole("manager"), (_req, res) => res.json(resumeSync()));

// --- Engineering quality (M5) ---
app.get("/tech-debt", (_req, res) => res.json(listTechDebt()));
app.post("/tech-debt", requireRole("manager"), (req, res) => { if (!req.body?.title) return res.status(400).json({ error: "title is required" }); res.json(addTechDebt(req.body)); });
app.patch("/tech-debt/:id", requireRole("manager"), (req, res) => { const r = updateTechDebt(req.params.id, req.body || {}); if (!r) return res.status(404).json({ error: "tech debt not found" }); res.json(r); });
app.delete("/tech-debt/:id", requireRole("manager"), (req, res) => { if (!removeTechDebt(req.params.id)) return res.status(404).json({ error: "tech debt not found" }); res.json({ ok: true }); });
app.get("/code-reviews", (_req, res) => res.json(listCodeReviews()));
app.post("/code-reviews", requireRole("manager"), (req, res) => { if (!req.body?.verdict) return res.status(400).json({ error: "verdict is required" }); res.json(addCodeReview(req.body)); });
app.get("/quality/metrics", (_req, res) => res.json(getQualityMetrics()));
app.post("/quality/metrics", requireRole("manager"), (req, res) => res.json(setQualityMetrics(req.body || {})));
app.get("/quality/summary", (_req, res) => res.json(qualitySummary()));

// --- Executive & meeting reports (M6) ---
app.get("/reports/executive", async (_req, res) => { try { res.json(await executiveSummary()); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.get("/reports/executive/narrative", async (_req, res) => { try { const text = await executiveNarrative(await executiveSummary()); res.json({ report: text }); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.get("/meeting/summary", async (_req, res) => { try { res.json(await meetingSummary()); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.get("/meeting/narrative", async (_req, res) => { try { const text = await meetingNarrative(await meetingSummary()); res.json({ report: text }); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });

// --- Governance scorecard ---
app.get("/governance/scorecard", async (_req, res) => { try { res.json(await governanceScorecard()); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });

// --- Git & PR governance ---
app.get("/governance/git", async (_req, res) => { try { res.json(await gitGovernance()); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });

// --- Orchestrator (M7) ---
app.get("/orchestrator/functions", (_req, res) => res.json(getFunctions()));
app.post("/orchestrator/run", async (req, res) => { try { res.json(await orchestrate(req.body || {})); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.get("/plugins", (_req, res) => res.json(listPlugins()));

// --- EDOS (V2): agent org chart, event bus, run audit, marketplace toggle ---
app.get("/agents", (_req, res) => res.json(agentRegistry.list()));
app.post("/agents/:id/enable", requireRole("admin"), (req, res) => res.json({ ok: agentRegistry.enable(req.params.id) }));
app.post("/agents/:id/disable", requireRole("admin"), (req, res) => res.json({ ok: agentRegistry.disable(req.params.id) }));
app.get("/agents/events", (_req, res) => res.json(listEvents()));
app.get("/agents/runs", (_req, res) => res.json(listAgentRuns()));
app.post("/agents/emit", requireRole("manager"), async (req, res) => {
  try { res.json({ runs: await emit({ type: req.body?.type, payload: req.body?.payload }) }); }
  catch (e) { res.status(400).json({ error: String(e.message || e) }); }
});

// --- Native ALM (Epics→Stories→Tasks, Test Management, hierarchy + traceability) ---
const almErr = (res, e) => res.status(400).json({ error: String(e.message || e) });
app.get("/alm/types", (_req, res) => res.json(alm.workTypes()));
app.get("/alm/items", (req, res) => res.json(listWorkItems(req.query || {})));
app.get("/alm/items/:id", (req, res) => { const i = getWorkItem(req.params.id); i ? res.json(i) : res.status(404).json({ error: "not found" }); });
app.get("/alm/items/:id/tree", (req, res) => { const t = alm.itemTree(req.params.id); t ? res.json(t) : res.status(404).json({ error: "not found" }); });
app.get("/alm/items/:id/trace", (req, res) => { const t = alm.traceabilityScore(req.params.id); t ? res.json(t) : res.status(404).json({ error: "not found" }); });
app.post("/alm/items", requireRole("manager"), async (req, res) => { try { res.json(await alm.createItem(req.body || {})); } catch (e) { almErr(res, e); } });
app.post("/alm/items/:id", requireRole("manager"), (req, res) => { try { res.json(alm.updateItem(req.params.id, req.body || {})); } catch (e) { almErr(res, e); } });
app.post("/alm/items/:id/transition", requireRole("manager"), (req, res) => { try { res.json(alm.transition(req.params.id, req.body?.state)); } catch (e) { almErr(res, e); } });
app.post("/alm/link", requireRole("manager"), (req, res) => { try { res.json(alm.link(req.body?.from_id, req.body?.to_id, req.body?.relation)); } catch (e) { almErr(res, e); } });
app.post("/alm/test/run", requireRole("manager"), async (req, res) => { try { res.json(await alm.recordResult(req.body || {})); } catch (e) { almErr(res, e); } });
app.get("/alm/test/results", (req, res) => res.json(alm.listTestResults(req.query?.test_case_id)));

// --- Backup / DR (E11b, admin) ---
app.get("/backups", requireRole("admin"), (_req, res) => res.json(listBackups()));
app.post("/backup", requireRole("admin"), (_req, res) => { try { res.json(createBackup()); } catch (e) { res.status(500).json({ error: String(e.message || e) }); } });
app.post("/backup/prune", requireRole("admin"), (req, res) => { const keep = Number(req.body?.keep) || 10; res.json(pruneBackups(keep)); });
app.get("/backups/:file/restore-info", requireRole("admin"), (req, res) => { try { res.json(restoreInstructions(req.params.file)); } catch (e) { res.status(404).json({ error: String(e.message || e) }); } });

const port = process.env.PORT || 3000;
// Restore the persisted LLM provider (survives restarts); env LLM_PROVIDER is the fallback default.
try { const p = getSetting("llm_provider"); if (p) llm.setProvider(p); } catch { /* invalid stored value → keep default */ }

app.listen(port, () => {
  console.log(`Vaxoora v${pkg.version} on http://localhost:${port} · LLM: ${llm.getProvider()}`);
  startScheduler();
  loadPlugins(join(dirname(fileURLToPath(import.meta.url)), "plugins"), pkg.version).catch(() => {});
  console.log(`EDOS: ${agentRegistry.load()} agents wired to the event bus`);
});
