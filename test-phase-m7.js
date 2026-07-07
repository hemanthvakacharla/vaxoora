// Phase M7 self-check: orchestration registry + validation layer (confidence+evidence, rejects empty).
// No live LLM. Temp DB via DB_PATH — set BEFORE importing db/orchestrator (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m7-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: orchestrator statically pulls in db-backed signal modules, and a
// hoisted static import would evaluate db.js against the shared default DB before DB_PATH is set.
const db = await import("./src/db.js");
const orch = await import("./src/orchestrator.js");

try {
  // Seed a couple of work items so status/risk have data.
  const a1 = db.upsertWorkItem({ source: "test", external_key: "M7-1", type: "story", title: "Cart", description: "x", status: "Done", story_points: 5 });
  db.snapshotWorkItem(a1.id);
  const a2 = db.upsertWorkItem({ source: "test", external_key: "M7-2", type: "story", title: "Search", description: "y", status: "In Progress", story_points: 3 });
  db.snapshotWorkItem(a2.id);

  const fns = orch.getFunctions();
  assert.ok(Array.isArray(fns) && fns.some((f) => f.id === "status") && fns.every((f) => "describe" in f && "kind" in f), "registry catalog exposes describe+kind");

  const a = await orch.runFunction("status");
  assert.ok(a.validated === true && a.confidence === 100 && typeof a.evidence === "string" && a.value, "deterministic artifact validated w/ confidence+evidence");

  const bad = await orch.runFunction("does_not_exist");
  assert.ok(bad.validated === false && bad.confidence === 0 && bad.issues.length > 0, "unknown fn rejected, not fabricated");

  orch.register({ id: "empty_probe", kind: "test", describe: "x", run: async () => ({ value: null, evidence: null }) });
  const e = await orch.runFunction("empty_probe");
  assert.ok(e.validated === false && e.confidence === 0 && e.issues.includes("no value produced"), "validation layer rejects empty producer");

  const r = await orch.orchestrate({});
  assert.ok(typeof r.overall_confidence === "number" && r.overall_confidence >= 0 && r.overall_confidence <= 100, "overall_confidence is a 0..100 number");
  assert.ok(r.accepted >= 1, "at least one accepted artifact");
  assert.ok(Array.isArray(r.artifacts) && r.artifacts.every((x) => "validated" in x && "confidence" in x && "evidence" in x), "every artifact carries confidence+evidence — F-E10.4");
  assert.ok(r.rejected >= 1, "the empty_probe was rejected");

  console.log("ok — M7: orchestration registry + validation layer (confidence+evidence, rejects empty)");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
