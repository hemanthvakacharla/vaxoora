// Sync service (M2): pulls work items via adapters, records runs, drives a poll scheduler.
import { getAdapter, listConnectors } from "./adapters/index.js";
import {
  startSyncRun,
  finishSyncRun,
  lastWatermark,
  listSyncRuns,
  getSchedule,
  upsertWorkItem,
  snapshotWorkItem,
} from "./db.js";

export async function runSync({ sources, mode = "incremental" } = {}) {
  if (!sources) {
    sources = listConnectors()
      .filter((c) => c.kind === "work_items" && c.configured)
      .map((c) => c.source);
  }

  for (const source of sources) {
    const run = startSyncRun({ source, mode });
    try {
      const since = mode === "incremental" ? lastWatermark(source) : undefined;
      const rows = await getAdapter(source).pullWorkItems({ since });
      let added = 0,
        changed = 0;
      for (const row of rows) {
        const wi = upsertWorkItem(row);
        const snap = snapshotWorkItem(wi.id);
        if (snap.isFirst) added++;
        else if (snap.changed) changed++;
      }
      finishSyncRun(run.id, { status: "ok", added, changed });
    } catch (e) {
      finishSyncRun(run.id, { status: "error", error: String(e.message || e) });
    }
  }

  return { runs: listSyncRuns(sources.length || 5) };
}

export function schedulerTick() {
  try {
    const s = getSchedule();
    if (s.paused_until && new Date(s.paused_until) > new Date()) return;
    const runs = listSyncRuns(1);
    const last = runs[0]?.finished_at;
    const dueMs = (s.interval_minutes || 60) * 60000;
    if (!last || Date.now() - new Date(last).getTime() >= dueMs) {
      runSync({ mode: "incremental" }).catch(() => {});
    }
  } catch {
    // ponytail: scheduler must never throw out of the interval tick
  }
}

export function startScheduler() {
  return setInterval(schedulerTick, 60000);
}
