// Deterministic delivery reports (Phase E). Pure math on top of listWorkItems()/load() —
// no LLM calls here (same split as scope.js: reports.js narrates, this computes the numbers).
import { listWorkItems, load, getRelease } from "./db.js";

// Tolerant status bucketing — source systems spell status differently (Jira "Done"/"Closed",
// ADO "Done"/"Removed", Excel free text).
function statusBucket(status) {
  const s = String(status || "");
  if (/done|closed|complete/i.test(s)) return "done";
  if (/progress|review|doing/i.test(s)) return "in_progress";
  return "todo";
}

function bucketSummary(items) {
  const total = items.length;
  let todo = 0, in_progress = 0, done = 0, points_total = 0, points_done = 0;
  for (const wi of items) {
    const bucket = statusBucket(wi.status);
    if (bucket === "done") done++;
    else if (bucket === "in_progress") in_progress++;
    else todo++;
    const pts = Number(wi.story_points) || 0;
    points_total += pts;
    if (bucket === "done") points_done += pts;
  }
  // pct_done prefers points (real "how much work"); falls back to item-count when nothing's pointed.
  const pct_done = points_total > 0 ? Math.round((points_done / points_total) * 100) : total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, todo, in_progress, done, points_total, points_done, pct_done };
}

export function coverageBySprint() {
  const groups = new Map();
  for (const wi of listWorkItems()) {
    const key = (wi.sprint && String(wi.sprint).trim()) || "(unassigned)";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(wi);
  }
  return [...groups.entries()].map(([sprint, items]) => ({ sprint, ...bucketSummary(items) }));
}

export function coverageByFeature() {
  const items = listWorkItems();
  // parent_id conventions vary by source: adapters (excel/jira/ado) store the human-readable
  // external key there, not the internal row id — index by both so either resolves.
  const byId = new Map();
  for (const wi of items) { byId.set(wi.id, wi); byId.set(wi.external_key, wi); }
  const groups = new Map();
  for (const wi of items) {
    if (/epic|feature/i.test(wi.type || "")) continue; // bucket children only, not the feature/epic row itself
    const key = wi.parent_id || "(none)";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(wi);
  }
  return [...groups.entries()].map(([parentId, children]) => {
    const parent = byId.get(parentId);
    const { total, done, pct_done, points_total, points_done } = bucketSummary(children);
    return { feature_id: parentId === "(none)" ? null : parentId, feature_title: parent?.title || "(no feature)", total, done, pct_done, points_total, points_done };
  });
}

export function statusRollup() {
  const items = listWorkItems();
  const by_status = {};
  let points_total = 0, points_done = 0;
  for (const wi of items) {
    const bucket = statusBucket(wi.status);
    by_status[bucket] = (by_status[bucket] || 0) + 1;
    const pts = Number(wi.story_points) || 0;
    points_total += pts;
    if (bucket === "done") points_done += pts;
  }
  const pct_done = points_total > 0 ? Math.round((points_done / points_total) * 100) : 0;
  return { by_status, points_total, points_done, pct_done, work_items: items.length, at_risk: load().risks.length };
}

// Deterministic release-readiness gate — expose every boolean so the UI can show WHY not ready,
// not just a red/green dot (docs/model-routing.md: "Release readiness gate ... ACs met? open risk?").
export function releaseReadiness(releaseId) {
  const release = getRelease(releaseId);
  if (!release) return null;
  const standards_total = release.standards.length;
  const standards_met = release.standards.filter((s) => s.met).length;
  const required_unmet = release.standards.filter((s) => s.required && !s.met).map((s) => s.criterion);

  const byId = new Map(listWorkItems().map((wi) => [wi.id, wi]));
  const stories = release.items.map((it) => byId.get(it.work_item_id)).filter(Boolean);
  const stories_total = stories.length;
  const stories_done = stories.filter((wi) => statusBucket(wi.status) === "done").length;
  const stories_pct = stories_total > 0 ? Math.round((stories_done / stories_total) * 100) : 0;

  const open_risks = load().risks.length;
  const ready = release.scope_locked && required_unmet.length === 0 && stories_pct >= 100;

  return { release, scope_locked: release.scope_locked, standards_total, standards_met, required_unmet, stories_total, stories_done, stories_pct, open_risks, ready };
}
