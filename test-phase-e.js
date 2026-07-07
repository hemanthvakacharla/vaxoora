// Phase E self-check: releases, standards, and the deterministic readiness/coverage reports.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-e-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const { coverageBySprint, statusRollup, releaseReadiness } = await import("./src/deliveryReports.js");

try {
  const release = db.createRelease({ name: "P1 Launch", target_date: "2026-07-31", notes: "first cut" });
  const standard = db.addStandard(release.id, { criterion: "Security review signed off", required: true });

  const wi = db.upsertWorkItem({ source: "test", external_key: "REL-1", type: "story", title: "Checkout redesign", description: "x", status: "In Progress", story_points: 5 });
  db.addReleaseItem(release.id, wi.id);

  // Not ready yet: required standard unmet, story not done.
  let readiness = releaseReadiness(release.id);
  assert.equal(readiness.ready, false, "not ready before standard/story complete");
  assert.deepEqual(readiness.required_unmet, ["Security review signed off"], "unmet required standard is named");
  assert.equal(readiness.stories_total, 1, "one linked story");
  assert.equal(readiness.stories_pct, 0, "story not done yet");

  // Mark the standard met and the story done — readiness should improve.
  db.setStandardMet(standard.id, { met: true, evidence: "signed off 2026-07-04" });
  db.upsertWorkItem({ source: "test", external_key: "REL-1", type: "story", title: "Checkout redesign", description: "x", status: "Done", story_points: 5 });

  readiness = releaseReadiness(release.id);
  assert.deepEqual(readiness.required_unmet, [], "required standard now met");
  assert.equal(readiness.stories_pct, 100, "story now done");
  assert.equal(readiness.standards_met, 1, "standards_met counts the met standard");
  // scope isn't locked yet, so overall readiness is still gated on that — the WHY is now just scope_locked.
  assert.equal(readiness.ready, false, "still gated on scope_locked");
  db.updateRelease(release.id, { scope_locked: true });
  assert.equal(releaseReadiness(release.id).ready, true, "ready once scope is locked too");

  // Sanity on the coverage/status reports.
  const bySprint = coverageBySprint();
  assert.equal(bySprint.length, 1, "one sprint bucket ((unassigned), since REL-1 has no sprint)");
  assert.equal(bySprint[0].sprint, "(unassigned)");
  assert.equal(bySprint[0].done, 1);
  assert.equal(bySprint[0].pct_done, 100);

  const rollup = statusRollup();
  assert.equal(rollup.work_items, 1);
  assert.equal(rollup.points_total, 5);
  assert.equal(rollup.points_done, 5);
  assert.equal(rollup.pct_done, 100);
  assert.equal(rollup.at_risk, 0, "no risks logged");

  console.log("ok — phase E: releases, standards, readiness gate, coverage/status reports");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
