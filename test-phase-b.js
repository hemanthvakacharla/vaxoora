// Phase B self-check: scope engine — baseline, creep metrics, grown work items
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unlinkSync, existsSync } from "node:fs";

// Set temp DB BEFORE importing db — module-level initialization reads process.env.DB_PATH
const tempDb = join(tmpdir(), `test-phase-b-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import AFTER setting DB_PATH. A STATIC import is hoisted above the assignment above,
// so db.js would initialize against the REAL database and the clearRegister() calls below would
// wipe real data (this exact bug repeatedly destroyed the demo seed). Dynamic import fixes it.
const db = await import("./src/db.js");
const scope = await import("./src/scope.js");

try {
  // Clean up any stale data from default database (module is cached, may hold leftover items from previous tests)
  const staleBaseline = db.listBaseline();
  for (const item of staleBaseline) {
    db.removeBaselineItem(item.id);
  }
  db.clearRegister("scope");
  db.clearRegister("work_item");
  db.clearRegister("work_item_snapshot");

  // Test 1: Baseline items — add 2, assert count, remove 1, assert count drops
  const base1 = db.addBaselineItem({ item: "Feature A", sow_ref: "SOW-1", phase: "Phase 1" });
  const base2 = db.addBaselineItem({ item: "Feature B", sow_ref: "SOW-2", phase: "Phase 1" });

  let baseline = db.listBaseline();
  assert.equal(baseline.length, 2, "Should have 2 baseline items after adding two");

  const removed = db.removeBaselineItem(base1.id);
  assert.equal(removed, true, "removeBaselineItem should return true");

  baseline = db.listBaseline();
  assert.equal(baseline.length, 1, "Should have 1 baseline item after removal");

  // Test 2: Scope register rows — one 'out' size 'L', one 'gray' size 'S'
  const report = {
    scope: [
      { ask: "Out of scope request", classification: "out", size: "L", note: "Large feature" },
      { ask: "Gray area request", classification: "gray", size: "S", note: "Boundary case" },
    ],
  };

  const items = [
    { type: "scope", index: 0, confidence: 95, band: "auto", verify_note: "", auto_applied: true },
    { type: "scope", index: 1, confidence: 85, band: "flagged", verify_note: "", auto_applied: false },
  ];

  db.apply(report, items, "test");

  const deltas = scope.listScopeDeltas();
  assert.equal(deltas.length, 2, "Should have 2 scope deltas");

  const outDelta = deltas.find((d) => d.classification === "out");
  const grayDelta = deltas.find((d) => d.classification === "gray");

  assert.ok(outDelta, "Should have out-of-scope delta");
  assert.ok(grayDelta, "Should have gray-area delta");
  assert.equal(outDelta.size, "L", "Out delta should be size L");
  assert.equal(grayDelta.size, "S", "Gray delta should be size S");

  // Test 3: Grown work items — create work_item, snapshot twice with different descriptions
  const wi = db.upsertWorkItem({
    source: "test",
    external_key: "WI-1",
    type: "story",
    title: "Test story",
    description: "Description version 1",
    status: "todo",
  });

  // First snapshot captures description hash
  const snap1 = db.snapshotWorkItem(wi.id);
  assert.equal(snap1.isFirst, true, "First snapshot should be marked isFirst");

  // Update work item with different description
  db.upsertWorkItem({
    source: "test",
    external_key: "WI-1",
    type: "story",
    title: "Test story",
    description: "Description version 2 — different content", // Changed!
    status: "todo",
  });

  // Second snapshot captures new description hash — different from first
  const snap2 = db.snapshotWorkItem(wi.id);
  assert.equal(snap2.isFirst, false, "Second snapshot should not be isFirst");
  assert.equal(snap2.changed, true, "Second snapshot should detect description changed");

  const grown = scope.listGrownWorkItems();
  assert.equal(grown.length, 1, "Should have exactly 1 silently-grown work item");
  assert.equal(grown[0].distinct_hashes, 2, "Grown item should have 2 distinct description hashes");

  // Test 4: Creep computation — all metrics
  const creep = scope.computeCreep();

  assert.equal(creep.baseline_count, 1, "baseline_count: 1 item remains");
  assert.equal(creep.out_count, 1, "out_count: 1 out-of-scope ask");
  assert.equal(creep.gray_count, 1, "gray_count: 1 gray-area ask");
  assert.equal(creep.grown_count, 1, "grown_count: 1 silently-grown work item");

  // ask_weight = out(L=8) + gray(S=1) = 9
  assert.equal(creep.ask_weight, 9, "ask_weight should be 8 (L) + 1 (S) = 9");

  // creep_pct = (out_count + gray_count) / baseline_count * 100 = (1+1)/1*100 = 200
  assert.equal(creep.creep_pct, 200, "creep_pct should be (1+1)/1*100 = 200");

  console.log("ok — phase B: baseline + creep + grown");
} finally {
  // Clean up temp DB (including WAL and shared memory files if present)
  if (existsSync(tempDb)) {
    unlinkSync(tempDb);
  }
  if (existsSync(tempDb + "-shm")) {
    unlinkSync(tempDb + "-shm");
  }
  if (existsSync(tempDb + "-wal")) {
    unlinkSync(tempDb + "-wal");
  }
}
