// Native ALM (Epics→…→Production Validation) over the polymorphic work_item table. The 27-level
// hierarchy is DATA (data/worktypes.json): a type declares its allowed parents, workflow, and fields.
// Connected vs Native is the adapter seam — native items are source="native"; the API/UI are identical.
// AI is the EDOS bus: creating a typed item emits its event, cascading the agent chain. No new AI code.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createNativeWorkItem, updateWorkItem, getWorkItem, listWorkItems, addLineageEdge, listLineageEdgesFor, addTestResult, listTestResults } from "./db.js";
import { emit } from "./eventBus.js";

const chart = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "data", "worktypes.json"), "utf8"));
const TYPES = new Map(chart.types.map((t) => [t.type, t]));
const workflowOf = (def) => chart.workflows[def.workflow] || chart.workflows.default;

export function workTypes() {
  return chart.types.map((t) => ({ ...t, states: workflowOf(t) }));
}
export const typeDef = (type) => TYPES.get(type) || null;

// Hierarchy rule: a type with parents:[] must be top-level; otherwise its parent item's type must be allowed.
function assertHierarchy(type, parent_id) {
  const def = TYPES.get(type);
  if (!def) throw new Error(`unknown work type: ${type}`);
  if (!parent_id) {
    if (def.parents.length) throw new Error(`${type} requires a parent of: ${def.parents.join(", ")}`);
    return;
  }
  const parent = getWorkItem(parent_id);
  if (!parent) throw new Error(`parent ${parent_id} not found`);
  if (!def.parents.includes(parent.type)) throw new Error(`${type} cannot be a child of ${parent.type} (allowed: ${def.parents.join(", ") || "none"})`);
}

export async function createItem(input) {
  const def = TYPES.get(input.type);
  if (!def) throw new Error(`unknown work type: ${input.type}`);
  if (!input.title) throw new Error("title required");
  assertHierarchy(input.type, input.parent_id);
  const state = input.state || workflowOf(def)[0];
  const item = createNativeWorkItem({ ...input, state, status: state });
  if (input.parent_id) addLineageEdge({ from_type: input.type, from_id: item.id, to_type: getWorkItem(input.parent_id).type, to_id: input.parent_id, relation: "child_of", verified: true });
  // AI integration: emit the type's bus event so subscribed agents react (story.created → backlog → …).
  if (def.event) await emit({ type: def.event, payload: { work_item_id: item.id, title: item.title } });
  return item;
}

export function updateItem(id, patch) {
  const item = getWorkItem(id);
  if (!item) throw new Error("item not found");
  if ("parent_id" in patch) assertHierarchy(item.type, patch.parent_id);
  return updateWorkItem(id, patch);
}

// Workflow transition — a state must exist in the type's workflow, else it's rejected (no arbitrary states).
export function transition(id, toState) {
  const item = getWorkItem(id);
  if (!item) throw new Error("item not found");
  const states = workflowOf(TYPES.get(item.type));
  if (!states.includes(toState)) throw new Error(`invalid state "${toState}" for ${item.type}; allowed: ${states.join(", ")}`);
  return updateWorkItem(id, { state: toState, status: toState });
}

// Typed non-hierarchy link (story↔test, bug↔release, …) via the existing lineage_edge table.
export function link(from_id, to_id, relation = "relates_to") {
  const a = getWorkItem(from_id), b = getWorkItem(to_id);
  if (!a || !b) throw new Error("both items must exist");
  return addLineageEdge({ from_type: a.type, from_id, to_type: b.type, to_id, relation, verified: true });
}

// Full subtree by parent_id.
export function itemTree(id) {
  const root = getWorkItem(id);
  if (!root) return null;
  const build = (node) => ({ ...node, children: listWorkItems({ parent_id: node.id }).map(build) });
  return build(root);
}

// Traceability score: how much of the required backbone is linked for this item. Honest — lists the
// missing hops. Reuses parent_id (hierarchy) + lineage_edge (typed links) + children.
const TRACE = {
  epic: [["child", "feature"]],
  feature: [["ancestor", "epic"], ["child", "story"]],
  story: [["ancestor", "feature"], ["ancestor", "epic"], ["child", "task"], ["link", "test_case"]],
  task: [["ancestor", "story"]],
  bug: [["link", "story"], ["link", "test_case"]],
  test_case: [["ancestor", "test_suite"], ["link", "story"]],
  release: [["child", "deployment"]],
  deployment: [["ancestor", "release"], ["child", "production_validation"]],
};
function ancestorsOf(item) {
  const out = []; let cur = item;
  while (cur?.parent_id) { cur = getWorkItem(cur.parent_id); if (!cur) break; out.push(cur); }
  return out;
}
export function traceabilityScore(id) {
  const item = getWorkItem(id);
  if (!item) return null;
  const reqs = TRACE[item.type] || [];
  if (!reqs.length) return { id, type: item.type, score: null, note: "no required backbone for this type", present: [], missing: [] };
  const ancestors = ancestorsOf(item);
  const children = listWorkItems({ parent_id: id });
  const linkedTypes = listLineageEdgesFor(id).map((e) => (e.from_id === id ? e.to_type : e.from_type));
  const has = (rel, type) =>
    rel === "ancestor" ? ancestors.some((a) => a.type === type)
      : rel === "child" ? children.some((c) => c.type === type)
        : linkedTypes.includes(type);
  const present = [], missing = [];
  for (const [rel, type] of reqs) (has(rel, type) ? present : missing).push(`${rel}:${type}`);
  return { id, type: item.type, score: Math.round((present.length / reqs.length) * 100), present, missing };
}

// Test execution → a result record; a failing case can spawn a linked native bug (defect).
export async function recordResult({ test_case_id, status, environment, duration_ms, evidence, note, create_defect } = {}) {
  const tc = getWorkItem(test_case_id);
  if (!tc || tc.type !== "test_case") throw new Error("test_case_id must reference a test_case");
  const result = addTestResult({ test_case_id, status, environment, duration_ms, evidence, note });
  transition(test_case_id, status === "passed" ? "passed" : status === "blocked" ? "blocked" : status === "failed" ? "failed" : "active");
  let defect = null;
  if (status === "failed" && create_defect) {
    defect = await createItem({ type: "bug", title: `Defect: ${tc.title}`, parent_id: test_case_id, priority: "high", fields: { environment, linked_test: test_case_id } });
  }
  return { result, defect };
}
export { listTestResults };
