// Phase M11 self-check: governance scorecard — weighted sub-scores, one grade, evidence, absent-input honesty.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m11-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const gov = await import("./src/governanceScore.js");

try {
  db.addBaselineItem({ item: "Checkout redesign", sow_ref: "SOW-1", phase: "P1" });

  const done = db.upsertWorkItem({ source: "test", external_key: "GOV-1", type: "story", title: "Checkout", description: "x", status: "Done", story_points: 5, sprint: "S1" });
  db.snapshotWorkItem(done.id);
  const wip = db.upsertWorkItem({ source: "test", external_key: "GOV-2", type: "story", title: "Cart", description: "y", status: "In Progress", story_points: 3, sprint: "S1" });
  db.snapshotWorkItem(wip.id);

  const g = await gov.governanceScorecard();

  assert.equal(typeof g.overall, "number");
  assert.ok(g.overall >= 0 && g.overall <= 100, "overall in 0..100");
  assert.ok(["A", "B", "C", "D", "F"].includes(g.grade), "grade is a letter");

  assert.ok(Array.isArray(g.subscores) && g.subscores.length >= 5, "at least 5 subscores");
  assert.ok(g.subscores.every((s) => "evidence" in s && "inputs_present" in s && "weight" in s),
    "every subscore cites evidence + declares presence + carries weight");

  assert.equal(typeof g.confidence, "number");
  assert.ok(g.confidence >= 0 && g.confidence <= 100, "confidence in 0..100");

  // DORA honesty: absent inputs disclosed, not faked.
  assert.equal(g.dora.lead_time_days.value, null, "lead time not fabricated");
  assert.ok(/connector|deploy|timestamps|incident/i.test(g.dora.lead_time_days.note), "absent DORA input disclosed");

  // Overall must EXCLUDE absent inputs: recompute the weighted avg over only inputs_present subs.
  const present = g.subscores.filter((s) => s.inputs_present);
  const wsum = present.reduce((a, s) => a + s.weight, 0);
  const expected = wsum ? Math.round(present.reduce((a, s) => a + s.score * s.weight, 0) / wsum) : 0;
  assert.equal(g.overall, expected, "overall = weighted avg over present inputs only (absent inputs not scored as 0)");

  console.log("ok — Governance scorecard: weighted scores, grade, evidence, absent-input honesty");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
