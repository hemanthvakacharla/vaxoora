// Phase M4 self-check: risk assessment + forecast are PURE MATH over existing modules.
// No API calls (the LLM narrative is not exercised here). Temp DB via DB_PATH — set BEFORE
// importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m4-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const { riskAssessment, forecast } = await import("./src/riskForecast.js");

try {
  // Baseline + an out-of-baseline delivered item so creep can register > 0.
  db.addBaselineItem({ item: "Checkout redesign", sow_ref: "SOW-1", phase: "P1" });

  // A DONE item with points in a named sprint → gives velocity a numeric source.
  db.upsertWorkItem({ source: "test", external_key: "M4-1", type: "story", title: "Checkout redesign", description: "x", status: "Done", sprint: "Sprint 1", story_points: 8 });
  // A Blocked in-progress item → exercises the blocked risk factor.
  db.upsertWorkItem({ source: "test", external_key: "M4-2", type: "story", title: "Payments gateway", description: "y", status: "Blocked", sprint: "Sprint 2", story_points: 5 });
  // An out-of-baseline item → scope creep.
  db.upsertWorkItem({ source: "test", external_key: "M4-3", type: "story", title: "New analytics dashboard (not in SOW)", description: "z", status: "To Do", sprint: "Sprint 2", story_points: 3 });

  const a = riskAssessment();
  assert.equal(typeof a.score, "number", "score is a number");
  assert.ok(a.score >= 0 && a.score <= 100, "score in 0..100");
  assert.ok(["low", "medium", "high"].includes(a.band), "band is low/medium/high");
  assert.ok(Array.isArray(a.factors), "factors is an array");
  assert.ok(a.factors.length > 0, "at least one factor");
  assert.ok(a.factors.every((f) => "evidence" in f && "value" in f), "every factor cites evidence + value");

  const f = forecast();
  assert.equal(typeof f.remaining_points, "number", "remaining_points is a number");
  assert.ok(f.velocity_per_sprint === null || typeof f.velocity_per_sprint === "number", "velocity is a number or null");
  assert.ok(f.projected_completion === null || /^\d{4}-\d{2}-\d{2}$/.test(f.projected_completion), "date or null, never fabricated");
  if (f.velocity_per_sprint === null) assert.ok(f.notes.length > 0, "absence of velocity is disclosed in notes");

  console.log("ok — M4: risk assessment + forecast (deterministic, evidence-cited)");
} finally {
  for (const file of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(file)) unlinkSync(file);
}
