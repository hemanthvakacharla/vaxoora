// Registers are the source of truth (Blueprint §8: "DB is truth"). SQLite via better-sqlite3 (ADR-001).
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
mkdirSync(dataDir, { recursive: true });
const DB_FILE = process.env.DB_PATH || join(dataDir, "delivery-brain.db");
const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");

// --- Backup / DR (E11b, ADR-006): native online snapshot via VACUUM INTO ---
export function dbPath() { return DB_FILE; }
export function backupTo(destPath) {
  if (typeof destPath !== "string" || !destPath) throw new Error("destPath required");
  db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`); // escape single quotes; we control the path
  return destPath;
}

// --- Tenancy (ADR-006): request-scoped tenant via AsyncLocalStorage; falls back to DEFAULT_TENANT ---
// With no request context (direct db calls in tests) getStore() is undefined -> DEFAULT_TENANT, so behavior is unchanged.
export const tenantContext = new AsyncLocalStorage(); // holds { tenant_id, user } per request
const DEFAULT_TENANT = "tenant_default";
export function activeTenantId() { return tenantContext.getStore()?.tenant_id || DEFAULT_TENANT; }

const REGISTERS = ["commitments", "scope", "decisions", "risks", "followups"];
const REGISTER_OF = { commitment: "commitments", scope: "scope", decision: "decisions", risk: "risks", followup: "followups" };

// Gate-derived registers: id, type, source, at, confidence, band, verify_note, auto_applied, data(JSON)
const registerCols = `
  id TEXT PRIMARY KEY,
  type TEXT,
  source TEXT,
  at TEXT,
  confidence INTEGER,
  band TEXT,
  verify_note TEXT,
  auto_applied INTEGER,
  data TEXT,
  project_id TEXT
`;
for (const t of [...REGISTERS, "review"]) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${t} (${registerCols})`);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS calibration (
    id TEXT PRIMARY KEY,
    item_ref TEXT,
    action TEXT,
    correction TEXT,
    original TEXT,
    at TEXT
  );

  CREATE TABLE IF NOT EXISTS work_item (
    id TEXT PRIMARY KEY,
    source TEXT,
    external_key TEXT,
    type TEXT,
    title TEXT,
    description TEXT,
    status TEXT,
    sprint TEXT,
    assignee TEXT,
    story_points REAL,
    acceptance_criteria TEXT,
    parent_id TEXT,
    labels TEXT,
    updated_at TEXT,
    raw TEXT,
    project_id TEXT,
    UNIQUE(project_id, source, external_key)
  );

  CREATE TABLE IF NOT EXISTS project (
    id TEXT PRIMARY KEY,
    name TEXT,
    client TEXT,
    status TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS app_state (
    k TEXT PRIMARY KEY,
    v TEXT
  );

  -- E11a tenancy + auth
  CREATE TABLE IF NOT EXISTS tenant (
    id TEXT PRIMARY KEY,
    name TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS app_user (
    id TEXT PRIMARY KEY,
    tenant_id TEXT,
    email TEXT,
    role TEXT,
    password_hash TEXT,
    created_at TEXT,
    UNIQUE(email)
  );

  CREATE TABLE IF NOT EXISTS session (
    token TEXT PRIMARY KEY,
    user_id TEXT,
    tenant_id TEXT,
    expires_at TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS work_item_snapshot (
    id TEXT PRIMARY KEY,
    work_item_id TEXT,
    captured_at TEXT,
    description_hash TEXT,
    status TEXT
  );

  CREATE TABLE IF NOT EXISTS lineage_edge (
    id TEXT PRIMARY KEY,
    from_type TEXT,
    from_id TEXT,
    to_type TEXT,
    to_id TEXT,
    relation TEXT,
    verified INTEGER
  );

  CREATE TABLE IF NOT EXISTS scope_baseline (
    id TEXT PRIMARY KEY,
    item TEXT,
    sow_ref TEXT,
    phase TEXT,
    locked_at TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS model_call (
    id TEXT PRIMARY KEY,
    task TEXT,
    model TEXT,
    tokens_in INTEGER,
    tokens_out INTEGER,
    latency_ms INTEGER,
    confidence_result INTEGER
  );

  -- Phase E: releases (docs/data-model.md: release / release_standard / release_item)
  CREATE TABLE IF NOT EXISTS release (
    id TEXT PRIMARY KEY,
    name TEXT,
    target_date TEXT,
    status TEXT,
    scope_locked INTEGER,
    notes TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS release_standard (
    id TEXT PRIMARY KEY,
    release_id TEXT,
    criterion TEXT,
    required INTEGER,
    met INTEGER,
    evidence TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS release_item (
    id TEXT PRIMARY KEY,
    release_id TEXT,
    work_item_id TEXT,
    project_id TEXT
  );

  -- Phase M2: sync loop
  CREATE TABLE IF NOT EXISTS sync_run (
    id TEXT PRIMARY KEY,
    source TEXT,
    mode TEXT,
    started_at TEXT,
    finished_at TEXT,
    status TEXT,
    added INTEGER,
    changed INTEGER,
    error TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS sync_schedule (
    project_id TEXT PRIMARY KEY,
    interval_minutes INTEGER,
    paused_until TEXT,
    per_source TEXT
  );

  -- Phase M5: engineering quality
  CREATE TABLE IF NOT EXISTS tech_debt (
    id TEXT PRIMARY KEY,
    title TEXT,
    area TEXT,
    severity TEXT,
    effort TEXT,
    work_item_id TEXT,
    status TEXT,
    note TEXT,
    created_at TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS code_review (
    id TEXT PRIMARY KEY,
    pr_ref TEXT,
    repo TEXT,
    work_item_key TEXT,
    verdict TEXT,
    findings TEXT,
    status TEXT,
    created_at TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS quality_metric (
    project_id TEXT PRIMARY KEY,
    coverage REAL,
    tests INTEGER,
    complexity REAL,
    duplication REAL,
    smells INTEGER,
    tech_debt_hours REAL,
    updated_at TEXT
  );

  -- EDOS (V2): event bus log (replayable/auditable) + per-agent run audit.
  CREATE TABLE IF NOT EXISTS event_log (
    id TEXT PRIMARY KEY,
    type TEXT,
    payload TEXT,
    emitted_by TEXT,
    at TEXT,
    project_id TEXT
  );

  CREATE TABLE IF NOT EXISTS agent_run (
    id TEXT PRIMARY KEY,
    agent_id TEXT,
    event_type TEXT,
    tier TEXT,
    model TEXT,
    artifact TEXT,
    confidence INTEGER,
    validated INTEGER,
    needs_human INTEGER,
    at TEXT,
    project_id TEXT
  );
`);

// Timestamps come from a monotonic seq (Date.now at module load), not per-call now() — keeps the store deterministic in tests.
let seq = Date.now();
const nextId = (prefix = "row") => `${prefix}_${seq++}`;
const nowFromSeq = () => new Date(seq).toISOString();

const j = (v) => JSON.stringify(v ?? null);
const parse = (s) => (s == null ? null : JSON.parse(s));

// --- Multi-project (active-project model) ---
// ponytail: one global "active project" — natural for a single delivery manager's tool.
// Per-user scoping is a project_id filter + auth away, if this ever becomes multi-user.
function ensureColumn(table, col, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
}
for (const t of [...REGISTERS, "review", "work_item", "scope_baseline"]) ensureColumn(t, "project_id", "TEXT");
// Native ALM: polymorphic work_item gains a workflow state, priority, ordering rank, and a generic
// fields blob (type-specific + custom fields). Columns, not tables — one item, many types.
for (const [c, d] of [["state", "TEXT"], ["priority", "TEXT"], ["rank", "REAL"], ["fields", "TEXT"]]) ensureColumn("work_item", c, d);
db.exec(`CREATE TABLE IF NOT EXISTS test_result (
  id TEXT PRIMARY KEY, test_case_id TEXT, run_ref TEXT, status TEXT, environment TEXT,
  duration_ms INTEGER, evidence TEXT, note TEXT, at TEXT, project_id TEXT
)`);

// Repo module: one connected code repo per project (the "paste a GitHub link" flow). token is
// optional — omitted means fall back to GITHUB_TOKEN env, so a link can be saved without a secret.
db.exec(`CREATE TABLE IF NOT EXISTS repo_connection (
  project_id TEXT PRIMARY KEY, provider TEXT, repo_url TEXT, owner TEXT, repo TEXT, token TEXT, connected_at TEXT
)`);

// E11a: tenant-scope the project table. Column add is idempotent (ensureColumn), backfill runs after so existing rows land in DEFAULT_TENANT.
db.prepare(`INSERT OR IGNORE INTO tenant (id, name, created_at) VALUES (?, 'Default', ?)`).run(DEFAULT_TENANT, nowFromSeq());
ensureColumn("project", "tenant_id", "TEXT");
db.prepare(`UPDATE project SET tenant_id = ? WHERE tenant_id IS NULL`).run(DEFAULT_TENANT);

// Active project is stored per-tenant (app_state key `active_project_${tenantId}`) so concurrent tenants never read each other's selection.
const activeKey = () => `active_project_${activeTenantId()}`;
const setActiveState = (id) =>
  db.prepare(`INSERT INTO app_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(activeKey(), id);

function ensureDefaultProject() {
  const tid = activeTenantId();
  if (db.prepare(`SELECT COUNT(*) c FROM project WHERE tenant_id = ?`).get(tid).c === 0) {
    const id = nextId("proj");
    db.prepare(`INSERT INTO project (id, name, client, status, created_at, tenant_id) VALUES (?, 'Default Project', NULL, 'active', ?, ?)`).run(id, nowFromSeq(), tid);
    setActiveState(id);
  }
}

export function activeProjectId() {
  ensureDefaultProject();
  const tid = activeTenantId();
  const row = db.prepare(`SELECT v FROM app_state WHERE k = ?`).get(activeKey());
  if (row?.v && db.prepare(`SELECT 1 FROM project WHERE id = ? AND tenant_id = ?`).get(row.v, tid)) return row.v;
  const first = db.prepare(`SELECT id FROM project WHERE tenant_id = ? ORDER BY created_at LIMIT 1`).get(tid);
  if (first) { setActiveState(first.id); return first.id; }
  return null;
}

export function createProject({ name, client }) {
  const tid = activeTenantId();
  const row = { id: nextId("proj"), name, client: client ?? null, status: "active", created_at: nowFromSeq(), tenant_id: tid };
  db.prepare(`INSERT INTO project (id, name, client, status, created_at, tenant_id) VALUES (@id, @name, @client, @status, @created_at, @tenant_id)`).run(row);
  if (db.prepare(`SELECT COUNT(*) c FROM project WHERE tenant_id = ?`).get(tid).c === 1) setActiveState(row.id);
  return row;
}
export const listProjects = () => db.prepare(`SELECT * FROM project WHERE tenant_id = ? ORDER BY created_at`).all(activeTenantId());
export const getActiveProject = () => db.prepare(`SELECT * FROM project WHERE id = ?`).get(activeProjectId());
export function setActiveProject(id) {
  if (!db.prepare(`SELECT 1 FROM project WHERE id = ? AND tenant_id = ?`).get(id, activeTenantId())) return null;
  setActiveState(id);
  return getActiveProject();
}

function rowFromRegister(r) {
  return { id: r.id, type: r.type, source: r.source, at: r.at, confidence: r.confidence, band: r.band, verify_note: r.verify_note, auto_applied: !!r.auto_applied, data: parse(r.data) };
}

export function load() {
  const pid = activeProjectId();
  const out = { ...Object.fromEntries(REGISTERS.map((r) => [r, []])), review: [], calibration: [] };
  for (const t of [...REGISTERS, "review"]) {
    out[t] = db.prepare(`SELECT * FROM ${t} WHERE project_id = ?`).all(pid).map(rowFromRegister);
  }
  out.calibration = db.prepare(`SELECT * FROM calibration`).all().map((r) => ({ id: r.id, item_ref: r.item_ref, action: r.action, correction: parse(r.correction), original: parse(r.original), at: r.at }));
  return out;
}

function insertInto(table, row) {
  db.prepare(`INSERT INTO ${table} (id, type, source, at, confidence, band, verify_note, auto_applied, data, project_id) VALUES (@id, @type, @source, @at, @confidence, @band, @verify_note, @auto_applied, @data, @project_id)`)
    .run({ project_id: activeProjectId(), ...row });
}

// Persist a verified analysis: auto/flagged rows land in registers, review-band rows queue for a click.
export function apply(report, items, source) {
  for (const item of items) {
    const data = report[registerKeyForType(item.type)]?.[item.index];
    const row = { id: nextId(), type: item.type, source, at: nowFromSeq(), confidence: item.confidence, band: item.band, verify_note: item.verify_note, auto_applied: item.auto_applied ? 1 : 0, data: j(data) };
    if (item.band === "review") insertInto("review", row);
    else if (REGISTER_OF[item.type]) insertInto(REGISTER_OF[item.type], row);
    // actions (jira_text/drafts) are always-human — surfaced in the report, never auto-written.
  }
  return load();
}

// Resolve a queued review item (Blueprint §4b: every human correction lands in calibration_log).
export function resolveReview(id, action, correction) {
  const row = db.prepare(`SELECT * FROM review WHERE id = ?`).get(id);
  if (!row) return null;
  db.prepare(`DELETE FROM review WHERE id = ?`).run(id);
  db.prepare(`INSERT INTO calibration (id, item_ref, action, correction, original, at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(nextId(), id, action, j(correction || null), row.data, nowFromSeq());
  if (action === "accept" && REGISTER_OF[row.type]) {
    const data = correction ? j(correction) : row.data;
    insertInto(REGISTER_OF[row.type], { id: row.id, type: row.type, source: row.source, at: row.at, confidence: row.confidence, band: "accepted", verify_note: row.verify_note, auto_applied: row.auto_applied, data, project_id: row.project_id });
  }
  return load();
}

function registerKeyForType(type) {
  return { commitment: "commitments", scope: "scope", decision: "decisions", risk: "risks", followup: "followups", action: "actions" }[type];
}

// --- New entities (docs/data-model.md) ---

export function descriptionHash(text) {
  return createHash("sha256").update(text || "").digest("hex");
}

const workItemCols = ["source", "external_key", "type", "title", "description", "status", "sprint", "assignee", "story_points", "acceptance_criteria", "parent_id", "labels", "updated_at", "raw"];

export function upsertWorkItem(wi) {
  const pid = wi.project_id || activeProjectId();
  const existing = db.prepare(`SELECT id FROM work_item WHERE project_id = ? AND source = ? AND external_key = ?`).get(pid, wi.source, wi.external_key);
  const id = existing?.id || nextId("wi");
  const row = {
    id,
    project_id: pid,
    source: wi.source,
    external_key: wi.external_key,
    type: wi.type,
    title: wi.title,
    description: wi.description,
    status: wi.status,
    sprint: wi.sprint ?? null,
    assignee: wi.assignee ?? null,
    story_points: wi.story_points ?? null,
    acceptance_criteria: j(wi.acceptance_criteria ?? []),
    parent_id: wi.parent_id ?? null,
    labels: j(wi.labels ?? []),
    updated_at: wi.updated_at || nowFromSeq(),
    raw: j(wi.raw ?? null),
  };
  if (existing) {
    db.prepare(`UPDATE work_item SET ${workItemCols.map((c) => `${c} = @${c}`).join(", ")} WHERE id = @id`).run(row);
  } else {
    db.prepare(`INSERT INTO work_item (id, project_id, ${workItemCols.join(", ")}) VALUES (@id, @project_id, ${workItemCols.map((c) => "@" + c).join(", ")})`).run(row);
  }
  return parseWorkItem(db.prepare(`SELECT * FROM work_item WHERE id = ?`).get(id));
}

function parseWorkItem(r) {
  if (!r) return r;
  return { ...r, acceptance_criteria: parse(r.acceptance_criteria), labels: parse(r.labels), raw: parse(r.raw), fields: parse(r.fields) };
}
export const getWorkItem = (id) => parseWorkItem(db.prepare(`SELECT * FROM work_item WHERE id = ?`).get(id));

// --- Native ALM item create/update (source="native"). Reuses the polymorphic work_item table. ---
export function createNativeWorkItem(wi) {
  const pid = wi.project_id || activeProjectId();
  const id = nextId("wi");
  const row = {
    id, project_id: pid, source: "native", external_key: wi.external_key || id, type: wi.type,
    title: wi.title, description: wi.description ?? null, status: wi.status ?? wi.state ?? null,
    state: wi.state ?? null, priority: wi.priority ?? null, rank: wi.rank ?? null,
    sprint: wi.sprint ?? null, assignee: wi.assignee ?? null, story_points: wi.story_points ?? null,
    acceptance_criteria: j(wi.acceptance_criteria ?? []), parent_id: wi.parent_id ?? null,
    labels: j(wi.labels ?? []), fields: j(wi.fields ?? {}), updated_at: nowFromSeq(), raw: j(null),
  };
  const cols = ["source", "external_key", "type", "title", "description", "status", "state", "priority", "rank", "sprint", "assignee", "story_points", "acceptance_criteria", "parent_id", "labels", "fields", "updated_at", "raw"];
  db.prepare(`INSERT INTO work_item (id, project_id, ${cols.join(", ")}) VALUES (@id, @project_id, ${cols.map((c) => "@" + c).join(", ")})`).run(row);
  return getWorkItem(id);
}

const ALM_PATCH_COLS = { title: 0, description: 0, status: 0, state: 0, priority: 0, rank: 0, sprint: 0, assignee: 0, story_points: 0, parent_id: 0, acceptance_criteria: 1, labels: 1, fields: 1 };
export function updateWorkItem(id, patch) {
  const existing = db.prepare(`SELECT * FROM work_item WHERE id = ?`).get(id);
  if (!existing) return null;
  const sets = [], vals = { id };
  for (const [k, isJson] of Object.entries(ALM_PATCH_COLS)) {
    if (!(k in patch)) continue;
    sets.push(`${k} = @${k}`); vals[k] = isJson ? j(patch[k]) : patch[k];
  }
  if (sets.length) { sets.push(`updated_at = @updated_at`); vals.updated_at = nowFromSeq(); db.prepare(`UPDATE work_item SET ${sets.join(", ")} WHERE id = @id`).run(vals); }
  return getWorkItem(id);
}

// --- Generic app settings (app_state k/v) — e.g. the active LLM provider ---
export const getSetting = (k, def = null) => { const r = db.prepare(`SELECT v FROM app_state WHERE k = ?`).get(k); return r ? r.v : def; };
export const setSetting = (k, v) => { db.prepare(`INSERT INTO app_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(k, v); return v; };

// --- Repo connection (Repo module) ---
export function getRepoConnection(projectId) {
  const pid = projectId || activeProjectId();
  return db.prepare(`SELECT * FROM repo_connection WHERE project_id = ?`).get(pid) ?? null;
}
export function setRepoConnection({ provider = "github", repo_url, owner, repo, token }) {
  const row = { project_id: activeProjectId(), provider, repo_url, owner, repo, token: token ?? null, connected_at: new Date().toISOString() };
  db.prepare(`INSERT INTO repo_connection (project_id, provider, repo_url, owner, repo, token, connected_at)
    VALUES (@project_id, @provider, @repo_url, @owner, @repo, @token, @connected_at)
    ON CONFLICT(project_id) DO UPDATE SET provider=excluded.provider, repo_url=excluded.repo_url, owner=excluded.owner, repo=excluded.repo, token=excluded.token, connected_at=excluded.connected_at`).run(row);
  return getRepoConnection();
}
export function removeRepoConnection() {
  return db.prepare(`DELETE FROM repo_connection WHERE project_id = ?`).run(activeProjectId()).changes > 0;
}

export function addTestResult(r) {
  const row = { id: nextId("tr"), test_case_id: r.test_case_id, run_ref: r.run_ref ?? null, status: r.status, environment: r.environment ?? null, duration_ms: r.duration_ms ?? null, evidence: j(r.evidence ?? null), note: r.note ?? null, at: nowFromSeq(), project_id: activeProjectId() };
  db.prepare(`INSERT INTO test_result (id, test_case_id, run_ref, status, environment, duration_ms, evidence, note, at, project_id) VALUES (@id, @test_case_id, @run_ref, @status, @environment, @duration_ms, @evidence, @note, @at, @project_id)`).run(row);
  return { ...row, evidence: parse(row.evidence) };
}
export function listTestResults(test_case_id) {
  const q = test_case_id
    ? db.prepare(`SELECT * FROM test_result WHERE project_id = ? AND test_case_id = ? ORDER BY id DESC`).all(activeProjectId(), test_case_id)
    : db.prepare(`SELECT * FROM test_result WHERE project_id = ? ORDER BY id DESC`).all(activeProjectId());
  return q.map((r) => ({ ...r, evidence: parse(r.evidence) }));
}

export function listWorkItems(filter = {}) {
  const f = { project_id: activeProjectId(), ...filter };
  const allowed = [...workItemCols, "project_id", "id"];
  const keys = Object.keys(f).filter((k) => allowed.includes(k));
  const where = keys.length ? `WHERE ${keys.map((k) => `${k} = @${k}`).join(" AND ")}` : "";
  return db.prepare(`SELECT * FROM work_item ${where}`).all(f).map(parseWorkItem);
}

// Diff description_hash across snapshots → silent scope growth (architecture.md).
export function snapshotWorkItem(workItemId) {
  const wi = db.prepare(`SELECT * FROM work_item WHERE id = ?`).get(workItemId);
  if (!wi) return null;
  const hash = descriptionHash(wi.description);
  const last = db.prepare(`SELECT * FROM work_item_snapshot WHERE work_item_id = ? ORDER BY captured_at DESC LIMIT 1`).get(workItemId);
  const isFirst = !last;
  // `changed` = silent scope growth: a prior snapshot existed and the description hash differs. First-seen is NOT growth.
  const changed = !isFirst && last.description_hash !== hash;
  db.prepare(`INSERT INTO work_item_snapshot (id, work_item_id, captured_at, description_hash, status) VALUES (?, ?, ?, ?, ?)`)
    .run(nextId("snap"), workItemId, nowFromSeq(), hash, wi.status);
  return { changed, isFirst };
}

export function addLineageEdge(edge) {
  const row = { id: edge.id || nextId("edge"), from_type: edge.from_type, from_id: edge.from_id, to_type: edge.to_type, to_id: edge.to_id, relation: edge.relation, verified: edge.verified ? 1 : 0 };
  db.prepare(`INSERT INTO lineage_edge (id, from_type, from_id, to_type, to_id, relation, verified) VALUES (@id, @from_type, @from_id, @to_type, @to_id, @relation, @verified)`).run(row);
  return { ...row, verified: !!row.verified };
}

export function listLineageEdgesFor(id) {
  return db.prepare(`SELECT * FROM lineage_edge WHERE from_id = ? OR to_id = ?`).all(id, id).map((e) => ({ ...e, verified: !!e.verified }));
}

export function addBaselineItem({ item, sow_ref, phase }) {
  const row = { id: nextId("base"), item, sow_ref: sow_ref ?? null, phase: phase ?? null, locked_at: nowFromSeq(), project_id: activeProjectId() };
  db.prepare(`INSERT INTO scope_baseline (id, item, sow_ref, phase, locked_at, project_id) VALUES (@id, @item, @sow_ref, @phase, @locked_at, @project_id)`).run(row);
  return row;
}

export function listBaseline() {
  return db.prepare(`SELECT * FROM scope_baseline WHERE project_id = ?`).all(activeProjectId());
}

export function removeBaselineItem(id) {
  return db.prepare(`DELETE FROM scope_baseline WHERE id = ?`).run(id).changes > 0;
}

// --- Query helpers for scope.js (keep db.js the only place that opens the database) ---

export function listRegisterRows(table) {
  return db.prepare(`SELECT * FROM ${table} WHERE project_id = ?`).all(activeProjectId()).map(rowFromRegister);
}

export function listWorkItemSnapshots(workItemId) {
  return db.prepare(`SELECT * FROM work_item_snapshot WHERE work_item_id = ?`).all(workItemId);
}

export function logModelCall(call) {
  const row = { id: call.id || nextId("call"), task: call.task, model: call.model, tokens_in: call.tokens_in ?? null, tokens_out: call.tokens_out ?? null, latency_ms: call.latency_ms ?? null, confidence_result: call.confidence_result ?? null };
  db.prepare(`INSERT INTO model_call (id, task, model, tokens_in, tokens_out, latency_ms, confidence_result) VALUES (@id, @task, @model, @tokens_in, @tokens_out, @latency_ms, @confidence_result)`).run(row);
  return row;
}

// Test utility: clear a register table (for test isolation only)
export function clearRegister(table) {
  db.prepare(`DELETE FROM ${table}`).run();
}

// --- Releases (Phase E, docs/data-model.md `release`/`release_standard*`) ---

const parseRelease = (r) => (r ? { ...r, scope_locked: !!r.scope_locked } : r);
const parseStandard = (r) => (r ? { ...r, required: !!r.required, met: !!r.met } : r);

export function createRelease({ name, target_date, notes }) {
  const row = { id: nextId("rel"), name, target_date: target_date ?? null, status: "planned", scope_locked: 0, notes: notes ?? null, project_id: activeProjectId() };
  db.prepare(`INSERT INTO release (id, name, target_date, status, scope_locked, notes, project_id) VALUES (@id, @name, @target_date, @status, @scope_locked, @notes, @project_id)`).run(row);
  return parseRelease(row);
}

export function listReleases() {
  return db.prepare(`SELECT * FROM release WHERE project_id = ?`).all(activeProjectId()).map(parseRelease);
}

export function getRelease(id) {
  const pid = activeProjectId();
  const r = db.prepare(`SELECT * FROM release WHERE id = ? AND project_id = ?`).get(id, pid);
  if (!r) return null;
  const items = db.prepare(`SELECT * FROM release_item WHERE release_id = ? AND project_id = ?`).all(id, pid);
  const standards = db.prepare(`SELECT * FROM release_standard WHERE release_id = ? AND project_id = ?`).all(id, pid).map(parseStandard);
  return { ...parseRelease(r), items, standards };
}

export function updateRelease(id, patch) {
  const pid = activeProjectId();
  const existing = db.prepare(`SELECT * FROM release WHERE id = ? AND project_id = ?`).get(id, pid);
  if (!existing) return null;
  const row = { ...existing };
  for (const k of ["name", "target_date", "status", "scope_locked", "notes"]) {
    if (k in patch) row[k] = k === "scope_locked" ? (patch[k] ? 1 : 0) : patch[k];
  }
  db.prepare(`UPDATE release SET name=@name, target_date=@target_date, status=@status, scope_locked=@scope_locked, notes=@notes WHERE id=@id`).run(row);
  return parseRelease(row);
}

export function addReleaseItem(releaseId, workItemId) {
  const row = { id: nextId("relitem"), release_id: releaseId, work_item_id: workItemId, project_id: activeProjectId() };
  db.prepare(`INSERT INTO release_item (id, release_id, work_item_id, project_id) VALUES (@id, @release_id, @work_item_id, @project_id)`).run(row);
  return row;
}

export function removeReleaseItem(releaseId, workItemId) {
  return db.prepare(`DELETE FROM release_item WHERE release_id = ? AND work_item_id = ?`).run(releaseId, workItemId).changes > 0;
}

export function addStandard(releaseId, { criterion, required }) {
  const row = { id: nextId("std"), release_id: releaseId, criterion, required: required ? 1 : 0, met: 0, evidence: null, project_id: activeProjectId() };
  db.prepare(`INSERT INTO release_standard (id, release_id, criterion, required, met, evidence, project_id) VALUES (@id, @release_id, @criterion, @required, @met, @evidence, @project_id)`).run(row);
  return parseStandard(row);
}

export function setStandardMet(standardId, { met, evidence }) {
  const existing = db.prepare(`SELECT * FROM release_standard WHERE id = ?`).get(standardId);
  if (!existing) return null;
  const row = { ...existing, met: met ? 1 : 0, evidence: evidence !== undefined ? evidence : existing.evidence };
  db.prepare(`UPDATE release_standard SET met=@met, evidence=@evidence WHERE id=@id`).run(row);
  return parseStandard(row);
}

// --- Sync (Phase M2) ---
// Uses real wall-clock time (not nowFromSeq): watermarks, countdowns, and pause windows must track actual time.

export function startSyncRun({ source, mode }) {
  const row = { id: nextId("syncrun"), source, mode, started_at: new Date().toISOString(), finished_at: null, status: "running", added: 0, changed: 0, error: null, project_id: activeProjectId() };
  db.prepare(`INSERT INTO sync_run (id, source, mode, started_at, finished_at, status, added, changed, error, project_id) VALUES (@id, @source, @mode, @started_at, @finished_at, @status, @added, @changed, @error, @project_id)`).run(row);
  return row;
}

export function finishSyncRun(id, { status, added = 0, changed = 0, error = null }) {
  const existing = db.prepare(`SELECT * FROM sync_run WHERE id = ?`).get(id);
  if (!existing) return null;
  const row = { ...existing, status, added, changed, error, finished_at: new Date().toISOString() };
  db.prepare(`UPDATE sync_run SET status=@status, added=@added, changed=@changed, error=@error, finished_at=@finished_at WHERE id=@id`).run(row);
  return row;
}

export function listSyncRuns(limit = 20) {
  return db.prepare(`SELECT * FROM sync_run WHERE project_id = ? ORDER BY started_at DESC LIMIT ?`).all(activeProjectId(), limit);
}

export function lastWatermark(source) {
  const r = db.prepare(`SELECT MAX(finished_at) m FROM sync_run WHERE source = ? AND status = 'ok' AND project_id = ?`).get(source, activeProjectId());
  return r?.m ?? null;
}

export function getSchedule() {
  const pid = activeProjectId();
  let row = db.prepare(`SELECT * FROM sync_schedule WHERE project_id = ?`).get(pid);
  if (!row) {
    row = { project_id: pid, interval_minutes: 60, paused_until: null, per_source: "{}" };
    db.prepare(`INSERT INTO sync_schedule (project_id, interval_minutes, paused_until, per_source) VALUES (@project_id, @interval_minutes, @paused_until, @per_source)`).run(row);
  }
  return { ...row, per_source: parse(row.per_source) };
}

export function setSchedule({ interval_minutes, per_source }) {
  const cur = getSchedule(); // ensures a row exists
  const row = {
    project_id: activeProjectId(),
    interval_minutes: interval_minutes ?? cur.interval_minutes,
    per_source: j(per_source ?? cur.per_source),
  };
  db.prepare(`UPDATE sync_schedule SET interval_minutes = @interval_minutes, per_source = @per_source WHERE project_id = @project_id`).run(row);
  return getSchedule();
}

export function pauseSync(minutes) {
  getSchedule(); // ensures a row exists
  db.prepare(`UPDATE sync_schedule SET paused_until = ? WHERE project_id = ?`).run(new Date(Date.now() + minutes * 60000).toISOString(), activeProjectId());
  return getSchedule();
}

export function resumeSync() {
  getSchedule(); // ensures a row exists
  db.prepare(`UPDATE sync_schedule SET paused_until = NULL WHERE project_id = ?`).run(activeProjectId());
  return getSchedule();
}

// --- Engineering quality (Phase M5) ---
// created_at uses new Date().toISOString() per contract; ORDER BY created_at DESC, id DESC
// gives a deterministic newest-first (id is seq-based/equal-width, breaks same-ms ties).

function classifySeverity(title) {
  if (/crash|security|data loss|corrupt/i.test(title || "")) return "high";
  if (/slow|perf|memory|leak/i.test(title || "")) return "med";
  return "low";
}

export function addTechDebt({ title, area = null, severity, effort, work_item_id = null, note = null }) {
  const row = {
    id: nextId("debt"),
    title,
    area,
    severity: severity || classifySeverity(title),
    effort: effort || "M",
    work_item_id,
    status: "open",
    note,
    created_at: new Date().toISOString(),
    project_id: activeProjectId(),
  };
  db.prepare(`INSERT INTO tech_debt (id, title, area, severity, effort, work_item_id, status, note, created_at, project_id) VALUES (@id, @title, @area, @severity, @effort, @work_item_id, @status, @note, @created_at, @project_id)`).run(row);
  return row;
}

export function listTechDebt() {
  return db.prepare(`SELECT * FROM tech_debt WHERE project_id = ? ORDER BY created_at DESC, id DESC`).all(activeProjectId());
}

export function updateTechDebt(id, patch) {
  const existing = db.prepare(`SELECT * FROM tech_debt WHERE id = ? AND project_id = ?`).get(id, activeProjectId());
  if (!existing) return null;
  const row = { ...existing };
  for (const k of ["status", "severity", "effort", "note"]) if (k in patch) row[k] = patch[k];
  db.prepare(`UPDATE tech_debt SET status=@status, severity=@severity, effort=@effort, note=@note WHERE id=@id`).run(row);
  return row;
}

export function removeTechDebt(id) {
  return db.prepare(`DELETE FROM tech_debt WHERE id = ? AND project_id = ?`).run(id, activeProjectId()).changes > 0;
}

const parseReview = (r) => (r ? { ...r, findings: parse(r.findings) ?? [] } : r);

export function addCodeReview({ pr_ref, repo = null, work_item_key = null, verdict, findings = [], status = "open" }) {
  const row = {
    id: nextId("cr"),
    pr_ref,
    repo,
    work_item_key,
    verdict,
    findings: j(findings),
    status,
    created_at: new Date().toISOString(),
    project_id: activeProjectId(),
  };
  db.prepare(`INSERT INTO code_review (id, pr_ref, repo, work_item_key, verdict, findings, status, created_at, project_id) VALUES (@id, @pr_ref, @repo, @work_item_key, @verdict, @findings, @status, @created_at, @project_id)`).run(row);
  return parseReview(row);
}

export function listCodeReviews() {
  return db.prepare(`SELECT * FROM code_review WHERE project_id = ? ORDER BY created_at DESC, id DESC`).all(activeProjectId()).map(parseReview);
}

const QUALITY_COLS = ["coverage", "tests", "complexity", "duplication", "smells", "tech_debt_hours"];

export function getQualityMetrics() {
  return db.prepare(`SELECT * FROM quality_metric WHERE project_id = ?`).get(activeProjectId()) ?? null;
}

// Merge against the existing row and apply only keys actually present (non-undefined) —
// a partial call must not null out previously-stored fields. No pre-created empty row,
// so getQualityMetrics() stays null until something is genuinely posted.
export function setQualityMetrics(metrics = {}) {
  const pid = activeProjectId();
  const cur = getQualityMetrics() || {};
  const row = { project_id: pid, updated_at: new Date().toISOString() };
  for (const k of QUALITY_COLS) row[k] = k in metrics && metrics[k] !== undefined ? metrics[k] : cur[k] ?? null;
  db.prepare(`INSERT INTO quality_metric (project_id, coverage, tests, complexity, duplication, smells, tech_debt_hours, updated_at) VALUES (@project_id, @coverage, @tests, @complexity, @duplication, @smells, @tech_debt_hours, @updated_at) ON CONFLICT(project_id) DO UPDATE SET coverage=excluded.coverage, tests=excluded.tests, complexity=excluded.complexity, duplication=excluded.duplication, smells=excluded.smells, tech_debt_hours=excluded.tech_debt_hours, updated_at=excluded.updated_at`).run(row);
  return getQualityMetrics();
}

// --- E11a tenant/user/session helpers (used by auth.js; never route password_hash to a response) ---

export function createTenant({ name }) {
  const row = { id: nextId("tenant"), name, created_at: nowFromSeq() };
  db.prepare(`INSERT INTO tenant (id, name, created_at) VALUES (@id, @name, @created_at)`).run(row);
  return row;
}

export function createUser({ tenant_id, email, role, password_hash }) {
  const row = { id: nextId("user"), tenant_id, email, role, password_hash, created_at: nowFromSeq() };
  db.prepare(`INSERT INTO app_user (id, tenant_id, email, role, password_hash, created_at) VALUES (@id, @tenant_id, @email, @role, @password_hash, @created_at)`).run(row); // throws on duplicate email (UNIQUE)
  return row;
}

export const getUserByEmail = (email) => db.prepare(`SELECT * FROM app_user WHERE email = ?`).get(email) ?? null;
export const getUserById = (id) => db.prepare(`SELECT * FROM app_user WHERE id = ?`).get(id) ?? null;

export function createSession({ user_id, tenant_id, token, expires_at }) {
  const row = { token, user_id, tenant_id, expires_at, created_at: new Date().toISOString() };
  db.prepare(`INSERT INTO session (token, user_id, tenant_id, expires_at, created_at) VALUES (@token, @user_id, @tenant_id, @expires_at, @created_at)`).run(row);
  return row;
}

export const getSession = (token) => db.prepare(`SELECT * FROM session WHERE token = ?`).get(token) ?? null;
export const deleteSession = (token) => db.prepare(`DELETE FROM session WHERE token = ?`).run(token).changes > 0;

// --- EDOS (V2): event bus + agent-run audit ---

export function logEvent({ type, payload, emitted_by }) {
  const row = { id: nextId("evt"), type, payload: j(payload ?? null), emitted_by: emitted_by ?? null, at: nowFromSeq(), project_id: activeProjectId() };
  db.prepare(`INSERT INTO event_log (id, type, payload, emitted_by, at, project_id) VALUES (@id, @type, @payload, @emitted_by, @at, @project_id)`).run(row);
  return { ...row, payload: parse(row.payload) };
}

export function listEvents(limit = 100) {
  return db.prepare(`SELECT * FROM event_log WHERE project_id = ? ORDER BY id DESC LIMIT ?`).all(activeProjectId(), limit).map((r) => ({ ...r, payload: parse(r.payload) }));
}

export function logAgentRun(run) {
  const row = {
    id: nextId("arun"), agent_id: run.agent_id, event_type: run.event_type, tier: run.tier, model: run.model,
    artifact: j(run.artifact ?? null), confidence: run.confidence ?? 0, validated: run.validated ? 1 : 0,
    needs_human: run.needs_human ? 1 : 0, at: nowFromSeq(), project_id: activeProjectId(),
  };
  db.prepare(`INSERT INTO agent_run (id, agent_id, event_type, tier, model, artifact, confidence, validated, needs_human, at, project_id) VALUES (@id, @agent_id, @event_type, @tier, @model, @artifact, @confidence, @validated, @needs_human, @at, @project_id)`).run(row);
  return { ...row, artifact: parse(row.artifact), validated: !!row.validated, needs_human: !!row.needs_human };
}

export function listAgentRuns(limit = 200) {
  return db.prepare(`SELECT * FROM agent_run WHERE project_id = ? ORDER BY id DESC LIMIT ?`).all(activeProjectId(), limit)
    .map((r) => ({ ...r, artifact: parse(r.artifact), validated: !!r.validated, needs_human: !!r.needs_human }));
}
