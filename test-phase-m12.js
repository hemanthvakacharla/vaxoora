// Phase M12 self-check: Git & PR governance pure helpers (commit/PR linkage, conventional commits,
// reviewer coverage) and the no-connector honesty path. No connector needed.
// Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m12-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const git = await import("./src/gitGovernance.js");

try {
  db.upsertWorkItem({ source: "test", external_key: "LOY-1", type: "story", title: "Enrol", description: "x", status: "In Progress" });
  db.upsertWorkItem({ source: "test", external_key: "LOY-2", type: "story", title: "Bump", description: "x", status: "In Progress" });

  const known = new Set(["LOY-1", "LOY-2"]);

  const cs = git.commitStats([
    { title: "feat: add LOY-1 enrol" },
    { title: "fixed a thing" },
    { title: "chore: bump deps LOY-2" },
  ], known);
  assert.equal(cs.total, 3, "linkage + conventional-commit detection");
  assert.equal(cs.linked, 2, "linkage + conventional-commit detection");
  assert.equal(cs.orphan, 1, "linkage + conventional-commit detection");
  assert.equal(cs.conventional, 2, "linkage + conventional-commit detection");
  assert.equal(cs.linked_pct, 67, "linked_pct rounds 2/3");

  const ps = git.prStats([
    { title: "LOY-1 work", reviewers: 2, is_draft: false },
    { title: "random", reviewers: 0, is_draft: true },
  ], known);
  assert.equal(ps.total, 2, "PR linkage");
  assert.equal(ps.linked, 1, "PR linkage");
  assert.equal(ps.no_reviewers, 1, "reviewer coverage");
  assert.equal(ps.drafts, 1, "draft detection");
  assert.equal(ps.reviewer_coverage_pct, 50, "reviewer coverage %");

  const g = await git.gitGovernance();
  assert.equal(g.connected, false, "no connector disclosed, not faked");
  assert.ok(Array.isArray(g.notes) && g.notes.some(n => /repo connector/.test(n)), "no connector disclosed, not faked");
  assert.equal(g.commits.total, 0, "empty, not fabricated");
  assert.equal(g.prs.total, 0, "empty, not fabricated");
  assert.equal(g.score, 0, "empty, not fabricated");

  console.log("ok — Git & PR governance: commit/PR linkage, conventional commits, reviewer coverage, no-connector honesty");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
