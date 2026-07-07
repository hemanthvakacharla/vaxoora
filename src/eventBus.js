// EDOS (V2) event bus — the one primitive V1 lacked. In-process pub/sub over the persisted
// event_log, so agents trigger agents (Story Created → Backlog → Architecture → …) while every
// hop stays replayable and auditable. No Kafka.
// ponytail: in-proc Map of type→handler[]; swap for a broker only when a real multi-node need names it.
import { logEvent } from "./db.js";

const handlers = new Map(); // eventType -> [{ agentId, handler }]
const MAX_DEPTH = 12; // cascade guard: a mis-wired subscribes/emits loop dies here, not in prod.

export function subscribe(eventType, agentId, handler) {
  if (!handlers.has(eventType)) handlers.set(eventType, []);
  handlers.get(eventType).push({ agentId, handler });
}

export function reset() { handlers.clear(); } // test isolation / registry reload

export function subscribers(eventType) {
  return (handlers.get(eventType) || []).map((h) => h.agentId);
}

// Emit one event: persist it, run every subscriber, collect their artifacts, and recurse into any
// downstream events they emit. Breadth-first; depth-capped. Returns the flat list of run records.
export async function emit(event, { depth = 0, emitted_by = null } = {}) {
  const persisted = logEvent({ type: event.type, payload: event.payload, emitted_by });
  const runs = [];
  if (depth >= MAX_DEPTH) return runs;
  for (const { agentId, handler } of handlers.get(event.type) || []) {
    const { run, emits = [] } = await handler({ ...event, id: persisted.id });
    if (run) runs.push(run);
    for (const next of emits) {
      runs.push(...(await emit(next, { depth: depth + 1, emitted_by: agentId })));
    }
  }
  return runs;
}
