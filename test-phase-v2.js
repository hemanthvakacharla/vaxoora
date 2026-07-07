// EDOS (V2) self-check: the org chart loads as data, one story cascades through the agent chain
// via the event bus, and the always-human guardrail holds (external agents never auto-apply).
// No API calls (deterministic runtime). Isolated DB per test.js pattern. Run: node test-phase-v2.js
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-v2-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

const registry = await import("./src/agentRegistry.js");
const { emit } = await import("./src/eventBus.js");
const { runAgent } = await import("./src/agentRuntime.js");

try {
  // Whole org chart is data: loading it registers every agent, no per-agent module.
  const count = registry.load();
  assert.ok(count >= 100, `expected the full org chart (>=100 agents), got ${count}`);

  // One story cascades through the wired chain: backlog → architecture → security → test → docs → release → exec → CEO.
  const runs = await emit({ type: "story.created", payload: { title: "As a user I can reset my password" } });
  const fired = new Set(runs.map((r) => r.agent_id));
  for (const id of ["backlog", "solution_architect", "security_architect", "test_planner", "documentation_agent", "release_train_engineer", "exec_reporting", "ceo"]) {
    assert.ok(fired.has(id), `chain broke: ${id} never fired from story.created`);
  }

  // Deterministic internal agent validates at 100 and auto-applies (needs_human false).
  const backlog = runs.find((r) => r.agent_id === "backlog");
  assert.equal(backlog.confidence, 100, "deterministic validated artifact should be confidence 100");
  assert.equal(backlog.needs_human, false, "internal analysis at 100 auto-applies");

  // GUARDRAIL: an external-action agent NEVER auto-applies, even at confidence 100.
  const { run: prRun } = await runAgent(registry.get("pull_request_agent"), { type: "test.trigger", payload: {} });
  assert.equal(prRun.external, true, "pull_request_agent is an external-action agent");
  assert.equal(prRun.needs_human, true, "external actions are always human-approved, at any confidence");

  // Marketplace: disabling an agent removes it from the bus (its chain hop goes silent).
  registry.disable("solution_architect");
  const runs2 = await emit({ type: "story.created", payload: { title: "x" } });
  assert.ok(!runs2.some((r) => r.agent_id === "solution_architect"), "disabled agent must not fire");
  registry.enable("solution_architect");

  console.log(`ok — ${count} agents loaded; story cascaded through ${runs.length} agent runs; external guardrail + marketplace toggle hold`);
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
