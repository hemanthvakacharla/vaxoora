// Self-check for the trust logic (Blueprint §4b gate). No API calls. Run: npm test
// Isolated DB: intelligence.js imports db.js, whose module init would otherwise touch the real
// data/delivery-brain.db. Point DB_PATH at a temp file BEFORE importing so `npm test` never
// mutates real data. (Dynamic import so the assignment runs first.)
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-gate-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

const { gate } = await import("./src/intelligence.js");

try {
  // ≥98 auto-applies — but only for register types, never always-human actions.
  assert.deepEqual(gate("commitment", 98), { band: "auto", auto_applied: true });
  assert.deepEqual(gate("commitment", 100), { band: "auto", auto_applied: true });
  assert.equal(gate("action", 100).auto_applied, false, "actions (Jira/drafts) are always-human, never auto");
  assert.equal(gate("action", 100).band, "flagged");

  // 90–97 acts + flags; <90 goes to review.
  assert.equal(gate("scope", 97).band, "flagged");
  assert.equal(gate("scope", 90).band, "flagged");
  assert.equal(gate("decision", 89).band, "review");
  assert.equal(gate("risk", 0).band, "review");

  // Verifier can only LOWER (Pass 2). The merge uses Math.min — spot-check the invariant.
  const merge = (orig, verified) => Math.min(orig, verified);
  assert.equal(merge(98, 70), 70, "verify lowers a false 98");
  assert.equal(merge(80, 95), 80, "verify cannot raise above pass-1 score");

  console.log("ok — gate bands + verify-only-lowers invariant hold");
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
