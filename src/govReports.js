// M6 governance reports. Pure AGGREGATION over already-built signals — no new DB tables, no LLM.
// Anti-hallucination: assemble ONLY real upstream values; every recommended action cites the signal
// that triggered it; a confidence score reflects data completeness; arrays stay empty (never fabricated)
// when no repo connector is present. The narrative (reports.js) may only restate these numbers.
import { statusRollup, coverageBySprint } from "./deliveryReports.js";
import { computeCreep } from "./scope.js";
import { riskAssessment, forecast } from "./riskForecast.js";
import { allSprintHealth } from "./sprintHealth.js";
import { qualitySummary } from "./quality.js";
import { buildTraceability } from "./traceability.js";
import { load, listWorkItems, getActiveProject } from "./db.js";

export async function executiveSummary() {
  const status = statusRollup();
  const creep = computeCreep();
  const risk = riskAssessment();
  const fc = forecast();
  const sprints = allSprintHealth();
  const quality = qualitySummary();
  const trace = await buildTraceability();
  const project = getActiveProject();

  const headline = {
    project: project?.name ?? null,
    pct_done: status.pct_done,
    risk_band: risk.band,
    risk_score: risk.score,
    projected_completion: fc.projected_completion,
    open_risks: status.at_risk,
  };

  // recommended_actions: deterministic rules — push only when the trigger fires; each cites its evidence.
  const recommended_actions = [];
  if (creep.creep_pct > 30) recommended_actions.push({ priority: "high", action: "Re-baseline scope with the client", reason: "scope creep exceeds 30% of baseline", evidence: "scope creep " + Math.round(creep.creep_pct) + "%" });
  if (risk.band === "high") recommended_actions.push({ priority: "high", action: "Address top risk drivers", reason: "overall risk is high", evidence: "risk score " + risk.score + "/100" });
  const unlinked = trace.gaps.unlinked_stories.length;
  if (unlinked > 0) recommended_actions.push({ priority: "med", action: "Link " + unlinked + " stories to a release", reason: "stories without a release path", evidence: unlinked + " unlinked stories" });
  const totalBlocked = sprints.reduce((sum, s) => sum + s.blocked, 0);
  if (totalBlocked > 0) recommended_actions.push({ priority: "high", action: "Unblock " + totalBlocked + " blocked stories", reason: "blocked work is stalled", evidence: totalBlocked + " blocked stories" });
  if (quality.metrics && quality.metrics.coverage != null && quality.metrics.coverage < 70) recommended_actions.push({ priority: "med", action: "Raise test coverage", reason: "coverage below 70%", evidence: "coverage " + quality.metrics.coverage + "%" });
  if (fc.velocity_per_sprint === null) recommended_actions.push({ priority: "med", action: "Log sprint completions so delivery can be forecast", reason: "no velocity signal to project completion", evidence: "no velocity signal" });

  // confidence: data-completeness heuristic (start 100, deduct for missing inputs).
  const notes = [];
  let conf = 100;
  if (fc.velocity_per_sprint === null) { conf -= 25; notes.push("no velocity — forecast omitted"); }
  if (!quality.metrics) { conf -= 15; notes.push("no code-quality metrics ingested"); }
  if (trace.notes.length) { conf -= 10; notes.push("repo not connected — commit/PR lineage partial"); }
  const confidence = { score: Math.max(0, conf), notes };

  return {
    headline,
    sections: { status, coverage: coverageBySprint(), creep, risk, forecast: fc, sprint_health: sprints, quality, traceability_gaps: trace.gaps },
    recommended_actions,
    confidence,
  };
}

export async function meetingSummary() {
  const items = listWorkItems();
  const bucket = (s) => (/done|closed|complete/i.test(s || "") ? "done" : /progress|review|doing/i.test(s || "") ? "in_progress" : "todo");
  const regs = load();
  const trace = await buildTraceability();

  // current: NOT time-filtered — we don't store reliable event times, so label honestly as "current".
  const current_done = items.filter((w) => bucket(w.status) === "done").map((w) => ({ key: w.external_key, title: w.title }));
  const current_in_progress = items.filter((w) => bucket(w.status) === "in_progress").map((w) => ({ key: w.external_key, title: w.title, assignee: w.assignee }));
  const blockers = items.filter((w) => /block/i.test(w.status || "")).map((w) => ({ key: w.external_key, title: w.title }));

  const risks = regs.risks.map((r) => ({ text: r.data?.quote || r.data?.description || r.data?.item || "—", confidence: r.confidence }));
  const scope_changes = regs.scope.map((r) => ({ text: r.data?.ask || r.data?.quote || "—", classification: r.data?.classification }));
  const decisions = regs.decisions.map((r) => ({ text: r.data?.decision || r.data?.quote || "—" }));
  const action_items = regs.followups.map((r) => ({ item: r.data?.description || r.data?.quote || "—", owner: r.data?.owner || r.data?.who || null, due: r.data?.due || null }));

  // commits/PRs from the traceability chains — stay empty without a repo connector (not fabricated).
  const recent_commits = [], recent_prs = [];
  for (const ch of trace.chains)
    for (const f of ch.features)
      for (const s of f.stories) {
        for (const c of s.commits) recent_commits.push({ story: s.key, id: c.id, title: c.title });
        for (const p of s.prs) recent_prs.push({ story: s.key, id: p.id, title: p.title });
      }

  return {
    project: getActiveProject()?.name ?? null,
    current_done, current_in_progress, blockers,
    risks, scope_changes, decisions, action_items,
    recent_commits, recent_prs,
    notes: trace.notes.slice(),
  };
}
