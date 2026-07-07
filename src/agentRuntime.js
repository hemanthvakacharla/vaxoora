// EDOS (V2) agent runtime — ONE runner for every agent in the org chart. An "agent" is data
// (id, tier, role, subscribes/emits); this turns a definition + an event into a validated,
// audited artifact. Deterministic by default (offline-safe, like orchestrator.js); a live LLM
// call is the same seam the rest of the app uses, gated behind AGENTS_LIVE + an API key.
import { complete, modelForTierActive, getProvider, providerConfigured } from "./llm.js";
import { validate } from "./orchestrator.js";
import { logAgentRun, logModelCall } from "./db.js";

const AUTO_APPLY_THRESHOLD = 98; // same bar as the V1 gate (intelligence.js)

// The always-human guardrail survives V2 unchanged: an agent whose action writes to the outside
// world (email, Jira/ADO, deploy, deletion, scope/date/budget commit) can NEVER auto-apply,
// at any confidence. Autonomy = analysis + recommendation; irreversible acts stay human-approved.
const isExternalAction = (def) => def.external === true;

// Deterministic artifact: what this agent contributes in reaction to the event. Honest — it cites
// the triggering event as evidence and never fabricates a downstream value it wasn't given.
function deterministicArtifact(def, event) {
  return {
    value: { agent: def.id, role: def.role, action: def.action || "analyze", on: event.type, payload: event.payload ?? null },
    evidence: `${def.name} (${def.dept}) reacted to ${event.type}`,
  };
}

async function liveArtifact(def, event, model) {
  const t = Date.now();
  const { text, usage } = await complete({
    model, max_tokens: 800,
    system: `You are the ${def.name} in an autonomous delivery org. Role: ${def.role}. ` +
      `Return a concise JSON object {summary, recommendation, evidence}. Never claim an external action was taken.`,
    messages: [{ role: "user", content: `Event ${event.type}: ${JSON.stringify(event.payload ?? {})}` }],
  });
  logModelCall({ task: `agent:${def.id}`, model, tokens_in: usage?.input_tokens, tokens_out: usage?.output_tokens, latency_ms: Date.now() - t });
  return { value: { agent: def.id, role: def.role, output: text }, evidence: `${def.name} via ${model}` };
}

// Live only when explicitly enabled AND the active provider (Claude/OpenAI/DeepSeek) has credentials.
const liveEnabled = () => process.env.AGENTS_LIVE === "true" && providerConfigured(getProvider());

// Run one agent against one event → { run, emits }. `run` is the audited record; `emits` are the
// downstream events the bus should cascade (this agent's declared outputs).
export async function runAgent(def, event) {
  const model = modelForTierActive(def.tier);
  let artifact;
  try {
    artifact = liveEnabled() ? await liveArtifact(def, event, model) : deterministicArtifact(def, event);
    artifact.tier = liveEnabled() ? "generative" : "deterministic";
  } catch (e) {
    artifact = { value: null, evidence: null, tier: "deterministic", error: String(e.message || e) };
  }
  const validated = validate(artifact); // same gate as every V1 output
  const external = isExternalAction(def);
  const needs_human = external || !validated.validated || validated.confidence < AUTO_APPLY_THRESHOLD;

  const run = logAgentRun({
    agent_id: def.id, event_type: event.type, tier: def.tier, model,
    artifact: validated.value, confidence: validated.confidence, validated: validated.validated, needs_human,
  });

  // Only cascade downstream events when the artifact validated — a failed agent doesn't fan out noise.
  const emits = validated.validated
    ? (def.emits || []).map((type) => ({ type, payload: { from: def.id, cause: event.type } }))
    : [];
  return { run: { ...run, needs_human, external }, emits };
}
