// M1 self-check: traceability engine — key extraction (no fabricated links) + gap detection.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m1-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

const db = await import("./src/db.js");
const { extractKeys, buildTraceability } = await import("./src/traceability.js");

try {
  // --- extractKeys: only accepts tokens that match a real work item ---
  const known = new Set(["LOY-1", "LOY-2", "123"]);
  assert.deepEqual(extractKeys("Fix LOY-1 and LOY-2 login", known).sort(), ["LOY-1", "LOY-2"]);
  assert.deepEqual(extractKeys("Refactor FAKE-999 nothing here", known), [], "unknown key is not fabricated");
  assert.deepEqual(extractKeys("ADO work AB#123 done", known), ["123"], "ADO AB# form resolves");
  assert.deepEqual(extractKeys("no refs at all", known), []);

  // --- gap detection: story not on any release, and one properly linked ---
  const feature = db.upsertWorkItem({ source: "test", external_key: "FEAT-1", type: "feature", title: "Loyalty", description: "x", status: "In Progress" });
  const linked = db.upsertWorkItem({ source: "test", external_key: "LOY-1", type: "story", title: "Earn points", description: "x", status: "Done", parent_id: "FEAT-1", story_points: 5 });
  db.upsertWorkItem({ source: "test", external_key: "LOY-9", type: "story", title: "Orphan story", description: "x", status: "To Do", story_points: 3 });

  const rel = db.createRelease({ name: "Loyalty v1", target_date: "2026-08-01" });
  db.addReleaseItem(rel.id, linked.id);

  const t = await buildTraceability();
  const gapKeys = t.gaps.unlinked_stories.map((s) => s.key);
  assert.ok(gapKeys.includes("LOY-9"), "orphan story flagged as no-release-path");
  assert.ok(!gapKeys.includes("LOY-1"), "released story is NOT flagged");
  assert.equal(t.summary.releases, 1);
  assert.equal(t.chains[0].features[0].feature.key, "FEAT-1", "chain groups the story under its feature");
  assert.equal(t.chains[0].features[0].stories[0].key, "LOY-1");
  // repo not configured → commit/PR tracing is noted, not fabricated
  assert.ok(t.notes.some((n) => /repo connector/.test(n)), "missing repo connector is disclosed, not faked");
  assert.equal(t.gaps.orphan_commits.length, 0, "no commits pulled → no orphan-commit claims");

  console.log("ok — M1: traceability key extraction + gap detection");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
