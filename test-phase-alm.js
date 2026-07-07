// Native ALM self-check: the hierarchy-as-data holds (valid nesting accepted, invalid rejected),
// workflow transitions are gated, traceability scores honestly, and a failed test spawns a linked
// defect. Deterministic, no API calls. Isolated DB per test.js pattern. Run: node test-phase-alm.js
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-alm-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

const alm = await import("./src/alm.js");
const mk = (type, title, parent_id, extra = {}) => alm.createItem({ type, title, parent_id, ...extra });

try {
  // Full backbone: portfolio → program → product → project → epic → feature → story → task.
  const portfolio = await mk("portfolio", "FY26 Portfolio");
  const program = await mk("program", "Loyalty Program", portfolio.id);
  const product = await mk("product", "Rewards App", program.id);
  const project = await mk("project", "Q3 Delivery", product.id);
  const epic = await mk("epic", "Passwordless auth", project.id, { fields: { budget: 50000 } });
  const feature = await mk("feature", "Magic-link login", epic.id, { fields: { wsjf: 12 } });
  const story = await mk("story", "As a user I can request a magic link", feature.id, { story_points: 5 });
  const task = await mk("task", "Build email sender", story.id);
  assert.equal(task.type, "task");
  assert.equal(story.state, "new", "initial state is the first workflow state");

  // Hierarchy-as-data: a story cannot hang directly off an epic; a portfolio cannot have a parent.
  await assert.rejects(() => mk("story", "orphan", epic.id), /cannot be a child of epic/);
  await assert.rejects(() => mk("portfolio", "nested", project.id), /cannot be a child of project/);

  // Workflow gate: only states in the type's workflow are allowed.
  assert.throws(() => alm.transition(story.id, "shipped"), /invalid state/);
  assert.equal(alm.transition(story.id, "active").state, "active");

  // Test management: plan → suite → case, then execute.
  const plan = await mk("test_plan", "Auth test plan", project.id);
  const suite = await mk("test_suite", "Login suite", plan.id, { fields: { suite_kind: "functional" } });
  const tcase = await mk("test_case", "Magic link arrives", suite.id);

  // Traceability: story is missing a linked test_case until we link it.
  let trace = alm.traceabilityScore(story.id);
  assert.ok(trace.missing.includes("link:test_case"), "story should flag the missing test link");
  alm.link(story.id, tcase.id, "tested_by");
  trace = alm.traceabilityScore(story.id);
  assert.ok(!trace.missing.includes("link:test_case"), "linking a test closes the gap");
  assert.ok(trace.present.includes("ancestor:epic"), "epic ancestor resolved through the feature");

  // A failing run with create_defect spawns a linked bug and moves the case to failed.
  const { result, defect } = await alm.recordResult({ test_case_id: tcase.id, status: "failed", environment: "staging", create_defect: true });
  assert.equal(result.status, "failed");
  assert.ok(defect && defect.type === "bug", "failed test with create_defect spawns a bug");
  assert.equal(defect.parent_id, tcase.id, "defect links to the failing test case");

  // Subtree assembles via parent_id.
  const tree = alm.itemTree(epic.id);
  assert.equal(tree.children[0].type, "feature");
  assert.equal(tree.children[0].children[0].type, "story");

  console.log(`ok — ALM: ${alm.workTypes().length} work types; full hierarchy + workflow gate + traceability score + test-driven defect all hold`);
} finally {
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
