// Phase M13 self-check: AI Copilot — grounded context + deterministic intent answers.
// No API calls (no ANTHROPIC_API_KEY needed). Temp DB via DB_PATH — set BEFORE importing db.
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m13-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
const db = await import("./src/db.js");
const copilot = await import("./src/copilot.js");

try {
  // Seed: a baseline item + a Done story w/ points in sprint S1 + a Blocked story; snapshot each.
  db.addBaselineItem({ item: "Checkout redesign", sow_ref: "SOW-1", phase: "P1" });
  for (const wi of [
    { external_key: "M13-1", title: "Checkout done", status: "Done", story_points: 5, sprint: "S1" },
    { external_key: "M13-2", title: "Payments stuck", status: "Blocked", story_points: 3, sprint: "S1" },
  ]) {
    const row = db.upsertWorkItem({ source: "test", type: "story", description: "x", ...wi });
    db.snapshotWorkItem(row.id);
  }

  const c = await copilot.buildContext();
  assert.equal(typeof c.grade, "string", "grade is a string");
  assert.equal(typeof c.overall, "number", "overall is a number");
  assert.equal(typeof c.risk_score, "number", "risk_score is a number");
  assert.ok(Array.isArray(c.releases_not_ready), "releases_not_ready is an array");

  const a1 = copilot.answerFromContext("what's the risk?", c);
  assert.ok(/risk/i.test(a1.answer), "risk question answered about risk");
  assert.ok(a1.evidence.length >= 1, "risk answer cites evidence");
  assert.equal(typeof a1.confidence, "number", "confidence is a number");
  assert.equal(a1.source, "grounded", "deterministic answers are grounded");

  const a2 = copilot.answerFromContext("is the release ready?", c);
  assert.ok(/release|ready|gate/i.test(a2.answer), "release question answered about releases");

  const a3 = copilot.answerFromContext("sprint health?", c);
  assert.ok(/sprint|blocked|aging/i.test(a3.answer), "sprint question answered about sprints");

  const a4 = copilot.answerFromContext("something totally unrelated", c);
  assert.ok(/grade|governance|ask me/i.test(a4.answer), "falls back to overview, never empty/fabricated");

  assert.ok(a1.evidence.every(e => typeof e === "string"), "every answer cites evidence strings");

  // Broadened metric coverage — scope creep, registers, weakest-area all answerable from captured facts.
  assert.ok(/creep/i.test(copilot.answerFromContext("what's the scope creep?", c).answer), "scope creep answered");
  assert.ok(/register|commitment|decision/i.test(copilot.answerFromContext("how many commitments and decisions?", c).answer), "registers answered");
  assert.ok(copilot.answerFromContext("what should we improve?", c).answer.length > 0, "weakest-area answered");

  // Operational / navigational intent → points at the view that performs it (no metric guess).
  for (const [q, view] of [["how do I plan a release?", "releases"], ["take me to sync", "sync"],
    ["where do I add a baseline item", "scope"], ["how do I import an excel file", "connectors"]]) {
    const r = copilot.answerFromContext(q, c);
    assert.ok(r.action && r.action.view === view, `"${q}" routes to ${view}, got ${r.action?.view}`);
    assert.ok(r.action.label, "action carries a button label");
  }
  // A question (not an operation) about the same topic still answers with data, not a nav action.
  assert.ok(!copilot.answerFromContext("is the release ready?", c).action, "questions don't hijack into navigation");

  console.log("ok — AI Copilot: grounded context + intent answers with evidence + confidence");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
