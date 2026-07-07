// Phase M6 self-check: executive summary + meeting intelligence (deterministic aggregation).
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m6-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const govReports = await import("./src/govReports.js");

try {
  // Seed a Done, an In Progress, and a Blocked story; snapshot each.
  for (const wi of [
    { external_key: "M6-1", title: "Checkout done", status: "Done", story_points: 5, sprint: "S1" },
    { external_key: "M6-2", title: "Search in flight", status: "In Progress", assignee: "sam" },
    { external_key: "M6-3", title: "Payments stuck", status: "Blocked" },
  ]) {
    const row = db.upsertWorkItem({ source: "test", type: "story", description: "x", ...wi });
    db.snapshotWorkItem(row.id);
  }

  const ex = await govReports.executiveSummary();
  assert.equal(typeof ex.headline.pct_done, "number", "headline pct_done is a number");
  assert.ok(["low", "medium", "high"].includes(ex.headline.risk_band), "risk_band is a known band");
  assert.ok(Array.isArray(ex.recommended_actions) && ex.recommended_actions.every(a => "evidence" in a && "action" in a), "every action cites evidence + action");
  assert.ok(typeof ex.confidence.score === "number" && ex.confidence.score >= 0 && ex.confidence.score <= 100, "confidence score is 0..100");
  assert.ok(ex.sections && ex.sections.status && ex.sections.risk, "sections wired");

  const mtg = await govReports.meetingSummary();
  assert.ok(Array.isArray(mtg.blockers) && mtg.blockers.some(b => /./.test(b.title)), "blockers carry titles");
  assert.ok(mtg.blockers.length >= 1, "the Blocked story surfaces");
  assert.ok(Array.isArray(mtg.current_done) && mtg.current_done.length >= 1, "the Done story surfaces");
  assert.ok(Array.isArray(mtg.action_items), "action_items is an array");
  assert.ok(Array.isArray(mtg.recent_commits), "recent_commits is an array even with no repo — not fabricated");

  console.log("ok — M6: executive summary + meeting intelligence (deterministic, evidence + confidence)");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
