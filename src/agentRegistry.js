// EDOS (V2) agent registry — loads the org chart (data), subscribes each ENABLED agent to the
// event bus, and is the marketplace surface (enable/disable/list). Adding an agent is a row in
// agents/org-chart.json; enabling one is a click. No per-agent code.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { subscribe, reset } from "./eventBus.js";
import { runAgent } from "./agentRuntime.js";

const chartPath = join(dirname(fileURLToPath(import.meta.url)), "..", "agents", "org-chart.json");

let AGENTS = new Map(); // id -> def
const disabled = new Set(); // marketplace: an id here is installed-but-off

export function load(defs) {
  const raw = defs || JSON.parse(readFileSync(chartPath, "utf8")).agents;
  AGENTS = new Map(raw.map((d) => [d.id, d]));
  wire();
  return AGENTS.size;
}

function wire() {
  reset();
  for (const def of AGENTS.values()) {
    if (disabled.has(def.id)) continue;
    for (const evt of def.subscribes || []) {
      subscribe(evt, def.id, (event) => runAgent(def, event));
    }
  }
}

export function enable(id) { if (!AGENTS.has(id)) return false; disabled.delete(id); wire(); return true; }
export function disable(id) { if (!AGENTS.has(id)) return false; disabled.add(id); wire(); return true; }

export const get = (id) => AGENTS.get(id) || null;
export function list() {
  return [...AGENTS.values()].map((d) => ({ id: d.id, name: d.name, dept: d.dept, tier: d.tier, external: !!d.external, enabled: !disabled.has(d.id), subscribes: d.subscribes || [], emits: d.emits || [], escalates_to: d.escalates_to ?? null }));
}
