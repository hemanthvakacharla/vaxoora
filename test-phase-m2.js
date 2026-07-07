// Phase M2 self-check: sync run lifecycle, watermark, schedule, pause/resume.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m2-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");

try {
  const r = db.startSyncRun({ source: "jira", mode: "full" });
  db.finishSyncRun(r.id, { status: "ok", added: 2, changed: 1 });
  const runs = db.listSyncRuns();
  assert.equal(runs[0].id, r.id, "most recent run is first");
  assert.equal(runs[0].status, "ok", "status recorded as ok");
  assert.equal(runs[0].added, 2, "added recorded");

  const wm = db.lastWatermark("jira");
  assert.equal(typeof wm, "string", "watermark is a string");
  assert.equal(wm, runs[0].finished_at, "watermark equals the ok run's finished_at");

  const e = db.startSyncRun({ source: "ado", mode: "full" });
  db.finishSyncRun(e.id, { status: "error", error: "nope" });
  assert.equal(db.lastWatermark("ado"), null, "error runs do not set a watermark");

  db.setSchedule({ interval_minutes: 30 });
  assert.equal(db.getSchedule().interval_minutes, 30, "interval persisted");

  const p = db.pauseSync(30);
  assert.ok(new Date(p.paused_until) > new Date(), "paused_until is in the future");
  const rz = db.resumeSync();
  assert.equal(rz.paused_until, null, "resume clears paused_until");

  console.log("ok — M2: sync run lifecycle, watermark, schedule, pause/resume");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
