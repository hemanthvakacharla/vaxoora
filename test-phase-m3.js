// Phase M3 self-check: sprint health metrics (velocity, wip, blocked, health score).
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m3-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const { sprintHealth, listSprints } = await import("./src/sprintHealth.js");

try {
  const done = db.upsertWorkItem({ source: "test", external_key: "S1-DONE", type: "story", title: "Login page", description: "x", status: "Done", sprint: "S1", story_points: 5 });
  db.snapshotWorkItem(done.id);
  const wip = db.upsertWorkItem({ source: "test", external_key: "S1-WIP", type: "story", title: "Checkout", description: "x", status: "In Progress", sprint: "S1", story_points: 3 });
  db.snapshotWorkItem(wip.id);
  const blocked = db.upsertWorkItem({ source: "test", external_key: "S1-BLOCK", type: "story", title: "Payments", description: "x", status: "Blocked", sprint: "S1", story_points: 0 });
  db.snapshotWorkItem(blocked.id);

  const h = sprintHealth("S1");
  assert.equal(h.done, 1, "one done story");
  assert.ok(h.in_progress >= 1, "at least one in-progress story");
  assert.equal(h.committed_points, 8, "5 + 3 committed points (blocked has 0)");
  assert.equal(h.done_points, 5, "done points from the done story");
  assert.equal(h.velocity, 5, "velocity equals done points");
  assert.equal(h.blocked, 1, "the Blocked story is counted");
  assert.ok(typeof h.health_score === "number" && h.health_score >= 0 && h.health_score <= 100, "health_score in [0,100]");
  assert.ok(Array.isArray(h.aging), "aging is an array");

  // aging must reflect genuine staleness (updated_at), not sync cadence: an in-progress story
  // last touched 10 days ago surfaces; a fresh one does not.
  const stale = db.upsertWorkItem({ source: "test", external_key: "S2-STALE", type: "story", title: "Stuck", description: "x", status: "In Progress", sprint: "S2", story_points: 2, updated_at: new Date(Date.now() - 10 * 86400000).toISOString() });
  db.snapshotWorkItem(stale.id);
  db.upsertWorkItem({ source: "test", external_key: "S2-FRESH", type: "story", title: "Moving", description: "x", status: "In Progress", sprint: "S2", story_points: 2, updated_at: new Date().toISOString() });
  const h2 = sprintHealth("S2");
  assert.ok(h2.aging.some((a) => a.key === "S2-STALE" && a.days >= 5), "10-day-idle story flagged as aging");
  assert.ok(!h2.aging.some((a) => a.key === "S2-FRESH"), "freshly-updated story not flagged");

  assert.ok(listSprints().includes("S1"), "listSprints includes S1");
  assert.ok(h.cycle_time_days === null || typeof h.cycle_time_days === "number", "cycle_time_days is null or a number");

  console.log("ok — M3: sprint health metrics (velocity, wip, blocked, health score)");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
