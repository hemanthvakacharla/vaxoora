// M7 AI Orchestration: registry + validation layer (ADR-004 pipeline / ADR-007 seam / F-E10.3-4).
// Roles→stages: register()=Planner catalog, runFunction()=Executor, validate()=Verifier, orchestrate()=composer.
// Deterministic, no live LLM. Anti-hallucination: an artifact with no value is rejected, never fabricated.
import { statusRollup } from "./deliveryReports.js";
import { computeCreep } from "./scope.js";
import { riskAssessment, forecast } from "./riskForecast.js";
import { allSprintHealth } from "./sprintHealth.js";
import { qualitySummary } from "./quality.js";
import { buildTraceability } from "./traceability.js";
import { executiveSummary } from "./govReports.js";

const REGISTRY = new Map();

export function register({ id, kind, describe, run, tier = "deterministic" }) {
  REGISTRY.set(id, { id, kind, describe, run, tier });
}

export function getFunctions() {
  return [...REGISTRY.values()].map(({ id, kind, describe, tier }) => ({ id, kind, describe, tier }));
}

// Verifier: every artifact must carry a value + evidence. Deterministic artifacts are exact (confidence 100)
// once a value exists; a missing value fails validation.
export function validate(artifact) {
  const issues = [];
  if (artifact.value === undefined || artifact.value === null) issues.push("no value produced");
  if (!artifact.evidence) issues.push("no evidence cited");
  const validated = issues.length === 0;
  const confidence = validated ? (artifact.tier === "deterministic" ? 100 : 90) : 0;
  return { ...artifact, validated, confidence, issues };
}

export async function runFunction(id, input) {
  const fn = REGISTRY.get(id);
  if (!fn) return validate({ id, kind: "unknown", value: null, evidence: null, tier: "deterministic" });
  try {
    const { value, evidence } = await fn.run(input);
    return validate({ id, kind: fn.kind, tier: fn.tier, value, evidence });
  } catch (e) {
    return validate({ id, kind: fn.kind, tier: fn.tier, value: null, evidence: null, error: String(e.message || e) });
  }
}

export async function orchestrate({ tasks } = {}) {
  const ids = (tasks && tasks.length) ? tasks : [...REGISTRY.keys()];
  const artifacts = [];
  for (const id of ids) artifacts.push(await runFunction(id));
  const validated = artifacts.filter(a => a.validated);
  const overall_confidence = validated.length ? Math.round(validated.reduce((s, a) => s + a.confidence, 0) / validated.length) : 0;
  return { artifacts, accepted: validated.length, rejected: artifacts.length - validated.length, overall_confidence };
}

// Pre-registered governance domain functions. Each run() returns { value, evidence } with a cited string.
register({ id: "status", kind: "metric", describe: "Delivery status rollup", run: async () => { const v = statusRollup(); return { value: v, evidence: `${v.work_items} work items, ${v.pct_done}% points done` }; } });
register({ id: "scope_creep", kind: "metric", describe: "Scope creep vs baseline", run: async () => { const v = computeCreep(); return { value: v, evidence: `creep ${v.creep_pct}% over ${v.baseline_count} baseline items` }; } });
register({ id: "risk", kind: "assessment", describe: "Delivery risk score", run: async () => { const v = riskAssessment(); return { value: v, evidence: `risk ${v.score}/100 (${v.band}), ${v.factors.length} factors` }; } });
register({ id: "forecast", kind: "forecast", describe: "Delivery forecast", run: async () => { const v = forecast(); return { value: v, evidence: v.projected_completion ? `ETA ${v.projected_completion} at ${v.velocity_per_sprint} pts/sprint` : "insufficient velocity data" }; } });
register({ id: "sprint_health", kind: "metric", describe: "Per-sprint health", run: async () => { const v = allSprintHealth(); return { value: v, evidence: `${v.length} sprint(s)` }; } });
register({ id: "quality", kind: "metric", describe: "Engineering quality", run: async () => { const v = qualitySummary(); return { value: v, evidence: `quality score ${v.score}, ${v.tech_debt.open} open debt` }; } });
register({ id: "traceability", kind: "report", describe: "Traceability gaps", run: async () => { const v = await buildTraceability(); return { value: v, evidence: `${v.summary.broken_links} broken links` }; } });
register({ id: "executive", kind: "report", describe: "Executive summary", run: async () => { const v = await executiveSummary(); return { value: v, evidence: `${v.recommended_actions.length} actions, confidence ${v.confidence.score}` }; } });
