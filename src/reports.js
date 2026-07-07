// Report intelligence layer (Phase B, F2/F6/F7/F13): free-text narratives, not gated JSON.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { complete, modelForTask } from "./llm.js";
import { logModelCall } from "./db.js";

const dir = dirname(fileURLToPath(import.meta.url));
const prompt = (name) => readFileSync(join(dir, "..", "prompts", name), "utf8");
const SYSTEM = prompt("system.md");

async function narrate(task, promptFile, data) {
  const user = prompt(promptFile).replace("{{data}}", JSON.stringify(data, null, 2));
  const model = modelForTask(task);
  const t = Date.now();
  const { text, usage } = await complete({ model, max_tokens: 16000, system: SYSTEM, messages: [{ role: "user", content: user }] });
  logModelCall({ task, model, tokens_in: usage?.input_tokens, tokens_out: usage?.output_tokens, latency_ms: Date.now() - t });
  return text;
}

export const scopeReport = (data) => narrate("scope_report", "scope-report.md", data);
export const crossReference = (data) => narrate("crossref", "crossref.md", data);
export const progressReport = (data) => narrate("progress_report", "progress-report.md", data);
export const releaseNote = (data) => narrate("release_note", "release-note.md", data);
export const riskNarrative = ({ assessment, forecast }) => narrate("risk_narrative", "risk-narrative.md", { assessment, forecast });
export const executiveNarrative = (summary) => narrate("exec_report", "exec-report.md", summary);
export const meetingNarrative = (summary) => narrate("meeting_summary", "meeting-summary.md", summary);
export const copilotAnswer = (question, facts) => narrate("copilot", "copilot.md", { question, facts });
