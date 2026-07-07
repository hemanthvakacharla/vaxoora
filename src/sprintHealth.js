// Sprint health metrics (Phase M3). Pure math over listWorkItems()/listWorkItemSnapshots() —
// anti-hallucination: where the local data can't support a metric (e.g. no status-transition
// history), return null and add a human-readable note. NEVER invent numbers.
import { listWorkItems, listWorkItemSnapshots } from "./db.js";

const AGING_DAYS = 5; // in-progress story with no change in >5 days is "aging"
const DAY_MS = 86400000;

// Tolerant status bucketing — copied from deliveryReports.js so both stay in lockstep.
function statusBucket(status) {
  const s = String(status || "");
  if (/done|closed|complete/i.test(s)) return "done";
  if (/progress|review|doing/i.test(s)) return "in_progress";
  return "todo";
}

const isBlocked = (wi) => /block/i.test(wi.status || "");

// Timestamp of the item's last GENUINE change: prefer the source system's updated_at; otherwise
// the captured_at of the newest snapshot whose (hash,status) differs from its predecessor.
// Unchanged sync snapshots are ignored so aging reflects real staleness, not sync cadence.
function lastChangeTime(wi) {
  if (wi.updated_at) return wi.updated_at;
  const snaps = listWorkItemSnapshots(wi.id).slice().sort((a, b) =>
    a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0);
  if (!snaps.length) return null;
  let last = snaps[0].captured_at; // first-seen counts as a change
  for (let i = 1; i < snaps.length; i++) {
    if (snaps[i].description_hash !== snaps[i - 1].description_hash || snaps[i].status !== snaps[i - 1].status) last = snaps[i].captured_at;
  }
  return last;
}

export function listSprints() {
  const seen = new Set();
  const out = [];
  for (const wi of listWorkItems()) {
    const s = wi.sprint || "";
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

export function sprintHealth(sprintName) {
  const items = listWorkItems().filter((w) => (w.sprint || "") === sprintName);
  const notes = [];

  let todo = 0, in_progress = 0, done = 0, committed_points = 0, done_points = 0;
  for (const wi of items) {
    const bucket = statusBucket(wi.status);
    const pts = Number(wi.story_points) || 0; // story_points can be null — coerce so it can't poison the sum
    committed_points += pts;
    if (bucket === "done") { done++; done_points += pts; }
    else if (bucket === "in_progress") in_progress++;
    else todo++;
  }
  const total = items.length;
  const velocity = done_points;
  const pct_done = committed_points > 0
    ? Math.round((done_points / committed_points) * 100)
    : total > 0 ? Math.round((done / total) * 100) : 0;
  const wip = in_progress;
  const blocked = items.filter(isBlocked).length;

  // aging: in-progress items whose last GENUINE change is older than AGING_DAYS.
  // last-change = the source system's updated_at (real last-touch) when present; else derived
  // from snapshots as the captured_at of the newest snapshot whose (hash,status) differs from
  // the prior one — so unchanged sync snapshots do NOT reset the clock (a plain max(captured_at)
  // would track last-SYNC and always read ~now, hiding real staleness).
  const now = Date.now();
  const aging = [];
  for (const wi of items) {
    if (statusBucket(wi.status) !== "in_progress") continue;
    const lastChange = lastChangeTime(wi);
    if (!lastChange) continue; // no signal at all → can't claim it's aging
    const days = Math.floor((now - new Date(lastChange)) / DAY_MS);
    if (days > AGING_DAYS) aging.push({ key: wi.external_key, title: wi.title, days });
  }
  aging.sort((a, b) => b.days - a.days);

  // cycle_time_days: average days from first in_progress snapshot to first done snapshot, over
  // done items that have BOTH. Needs 2+ syncs straddling the transition — usually absent in
  // single-load data, so null + note is the expected path, not a defect.
  let cycleSum = 0, cycleN = 0;
  for (const wi of items) {
    if (statusBucket(wi.status) !== "done") continue;
    const snaps = listWorkItemSnapshots(wi.id)
      .slice()
      .sort((a, b) => (a.captured_at < b.captured_at ? -1 : a.captured_at > b.captured_at ? 1 : 0)); // listWorkItemSnapshots has no ORDER BY
    const firstInProgress = snaps.find((s) => statusBucket(s.status) === "in_progress");
    const firstDone = snaps.find((s) => statusBucket(s.status) === "done");
    if (!firstInProgress || !firstDone) continue;
    cycleSum += (new Date(firstDone.captured_at) - new Date(firstInProgress.captured_at)) / DAY_MS;
    cycleN++;
  }
  let cycle_time_days = null;
  if (cycleN > 0) cycle_time_days = Math.round((cycleSum / cycleN) * 10) / 10;
  else notes.push("cycle time needs status-transition history (more syncs)");

  if (committed_points === 0) notes.push("no story points on this sprint — % is item-count based");

  const health_score = Math.max(0, Math.min(100, Math.round(pct_done - 10 * blocked - 5 * aging.length)));

  return {
    sprint: sprintName, total, todo, in_progress, done,
    committed_points, done_points, velocity, pct_done,
    wip, blocked, aging, cycle_time_days, health_score, notes,
  };
}

export function allSprintHealth() {
  return listSprints().map(sprintHealth);
}
