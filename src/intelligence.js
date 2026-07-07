import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { complete, modelForTask } from "./llm.js";

const dir = dirname(fileURLToPath(import.meta.url));
const prompt = (name) => readFileSync(join(dir, "..", "prompts", name), "utf8");
const SYSTEM = prompt("system.md");
const ANALYZE = prompt("analyze.md");
const VERIFY = prompt("verify.md");

// Item types the app may auto-write to a register. jira_text / drafts are always-human (Blueprint §4b).
const AUTO_TYPES = ["commitment", "scope", "decision", "risk", "followup"];

const ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    commitments: { type: "array", items: obj({ quote: "string", who: "string", risk: enumStr(["green", "yellow", "red"]), confidence: "integer" }) },
    scope: { type: "array", items: obj({ ask: "string", classification: enumStr(["in_baseline", "gray", "out"]), size: "string", note: "string", confidence: "integer" }) },
    decisions: { type: "array", items: obj({ decision: "string", decider: "string", written_confirmation: "boolean", confidence: "integer" }) },
    risks: { type: "array", items: obj({ description: "string", confidence: "integer" }) },
    followups: { type: "array", items: obj({ item: "string", owner: "string", owed_to: "string", channel: "string", due: "string", confidence: "integer" }) },
    actions: { type: "array", items: obj({ recap: "string", jira_text: "string", confidence: "integer" }) },
  },
  required: ["commitments", "scope", "decisions", "risks", "followups", "actions"],
};

const VERIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    items: { type: "array", items: obj({ id: "string", confidence: "integer", note: "string" }) },
  },
  required: ["items"],
};

function obj(props) {
  return { type: "object", additionalProperties: false, required: Object.keys(props), properties: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, typeof v === "string" ? { type: v } : v])) };
}
function enumStr(values) { return { type: "string", enum: values }; }

async function ask({ task, system, user, schema, cacheSystem }) {
  const { text } = await complete({
    model: modelForTask(task),
    max_tokens: 16000,
    system,
    cacheSystem,
    schema,
    messages: [{ role: "user", content: user }],
  });
  return JSON.parse(text || "{}");
}

// Flatten the report into id'd items so the verifier and the gate can address each one.
function flatten(report) {
  const out = [];
  const push = (type, i, confidence, summary) => out.push({ id: `${type}[${i}]`, type, index: i, confidence, summary });
  report.commitments?.forEach((x, i) => push("commitment", i, x.confidence, x.quote));
  report.scope?.forEach((x, i) => push("scope", i, x.confidence, x.ask));
  report.decisions?.forEach((x, i) => push("decision", i, x.confidence, x.decision));
  report.risks?.forEach((x, i) => push("risk", i, x.confidence, x.description));
  report.followups?.forEach((x, i) => push("followup", i, x.confidence, x.item));
  report.actions?.forEach((x, i) => push("action", i, x.confidence, x.recap));
  return out;
}

// Band an item after verification (Blueprint §4b gate).
export function gate(type, confidence) {
  const autoEligible = AUTO_TYPES.includes(type);
  if (confidence >= 98 && autoEligible) return { band: "auto", auto_applied: true };
  if (confidence >= 90) return { band: "flagged", auto_applied: false };
  return { band: "review", auto_applied: false };
}

export async function analyzeConversation(text, source = "pasted") {
  const user = ANALYZE.replaceAll("{{source}}", source).replace("{{text}}", text);
  const report = await ask({ task: "analyze", system: SYSTEM, user, schema: ANALYSIS_SCHEMA, cacheSystem: true });

  const items = flatten(report);
  let verified = { items: [] };
  if (items.length) {
    const list = items.map((i) => `${i.id} : ${i.confidence} : ${i.summary}`).join("\n");
    const vUser = VERIFY.replaceAll("{{source}}", source).replace("{{items}}", list);
    verified = await ask({ task: "verify", system: SYSTEM, user: vUser, schema: VERIFY_SCHEMA, cacheSystem: true });
  }
  const vById = new Map(verified.items.map((v) => [v.id, v]));

  // Merge: confidence can only be lowered; apply the gate.
  for (const item of items) {
    const v = vById.get(item.id);
    const finalConfidence = v ? Math.min(item.confidence, v.confidence) : item.confidence;
    const g = gate(item.type, finalConfidence);
    Object.assign(item, { confidence: finalConfidence, verify_note: v?.note || "", ...g });
  }
  return { report, items };
}
