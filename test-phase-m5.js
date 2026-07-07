// Phase M5 self-check: tech-debt classify/CRUD, quality metrics, code reviews, summary.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m5-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const quality = await import("./src/quality.js");

try {
  const d = db.addTechDebt({ title: "Security hole in auth" });
  assert.equal(d.severity, "high", "severity classified from title heuristic");
  assert.equal(d.status, "open", "new tech debt is open");
  assert.equal(d.effort, "M", "default effort is M");

  const d2 = db.addTechDebt({ title: "minor typo", severity: "low", effort: "S" });
  assert.equal(d2.severity, "low", "explicit severity respected");

  const list = db.listTechDebt();
  assert.equal(list.length, 2, "two tech debt rows");
  assert.equal(list[0].id, d2.id, "newest first — d2 leads");

  const u = db.updateTechDebt(d.id, { status: "resolved" });
  assert.equal(u.status, "resolved", "status patched to resolved");

  assert.strictEqual(db.getQualityMetrics(), null, "no metrics ingested yet — must be null, not zeros");

  const m = db.setQualityMetrics({ coverage: 72, duplication: 4 });
  assert.equal(m.coverage, 72, "setQualityMetrics returns stored coverage");
  assert.equal(db.getQualityMetrics().coverage, 72, "coverage persisted");

  const cr = db.addCodeReview({ pr_ref: "PR-1", verdict: "changes_requested", findings: [{ file: "a.js", severity: "high", summary: "x" }] });
  assert.ok(Array.isArray(cr.findings) && cr.findings.length === 1, "findings parsed back to an array");

  const s = quality.qualitySummary();
  assert.ok(typeof s.score === "number" && s.score >= 0 && s.score <= 100, "score is 0-100");
  assert.equal(s.tech_debt.total, 2, "summary counts both debt rows");
  assert.equal(typeof s.tech_debt.by_severity, "object", "by_severity is an object");

  console.log("ok — M5: tech-debt classify/CRUD, quality metrics, code reviews, summary");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
