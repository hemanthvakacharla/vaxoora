// Offline check: multi-project isolation. No API calls. Temp DB via DB_PATH.
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";

const dbPath = join(tmpdir(), `db-proj-${process.pid}.db`);
process.env.DB_PATH = dbPath;
const db = await import("./src/db.js");

try {
  const a = db.createProject({ name: "Acme CRM", client: "Acme" });
  const b = db.createProject({ name: "Globex Portal", client: "Globex" });
  assert.equal(db.listProjects().length, 2);
  assert.equal(db.getActiveProject().id, a.id, "first project is active");

  // Work items are project-scoped.
  db.setActiveProject(b.id);
  db.upsertWorkItem({ source: "excel", external_key: "GLX-1", type: "story", title: "Login", description: "x" });
  assert.equal(db.listWorkItems().length, 1, "B sees its work item");
  db.setActiveProject(a.id);
  assert.equal(db.listWorkItems().length, 0, "A does not see B's work item");

  // Same external_key can exist in both projects (unique is per-project).
  db.upsertWorkItem({ source: "excel", external_key: "GLX-1", type: "story", title: "Login A", description: "y" });
  assert.equal(db.listWorkItems().length, 1, "A has its own GLX-1");

  // Baseline + registers are project-scoped.
  db.addBaselineItem({ item: "A baseline", phase: "P1" });
  assert.equal(db.listBaseline().length, 1);
  db.setActiveProject(b.id);
  assert.equal(db.listBaseline().length, 0, "B has no baseline");

  // Registers isolate via apply/load.
  const rep = { scope: [{ ask: "extra", classification: "out", size: "M", note: "", confidence: 99 }] };
  const items = [{ type: "scope", index: 0, confidence: 99, band: "flagged", verify_note: "", auto_applied: false }];
  db.apply(rep, items, "test"); // under B
  assert.equal(db.load().scope.length, 1, "B has the scope row");
  db.setActiveProject(a.id);
  assert.equal(db.load().scope.length, 0, "A does not see B's scope row");

  console.log("ok — projects: isolation of work items, baseline, registers");
} finally {
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) rmSync(f, { force: true });
}
