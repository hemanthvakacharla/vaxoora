// Governance scorecard — rolls every governance signal into weighted sub-scores
// + one overall grade. Anti-hallucination: absent inputs are marked
// inputs_present:false, EXCLUDED from the weighted avg (weights renormalized),
// and noted — never scored as 0. DORA signals we can't measure return null + note.
import { statusRollup } from "./deliveryReports.js";
import { computeCreep } from "./scope.js";
import { allSprintHealth } from "./sprintHealth.js";
import { riskAssessment } from "./riskForecast.js";
import { qualitySummary } from "./quality.js";
import { buildTraceability } from "./traceability.js";
import { listReleases } from "./db.js";

const GRADE = (s) => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : s >= 60 ? "D" : "F");

export async function governanceScorecard() {
  const status = statusRollup(),
    creep = computeCreep(),
    sprints = allSprintHealth(),
    risk = riskAssessment(),
    quality = qualitySummary();
  const trace = await buildTraceability();

  const subs = [];

  // 1. Delivery (weight 25) — always present
  subs.push({
    key: "delivery",
    label: "Delivery",
    weight: 25,
    score: Math.round(status.pct_done),
    grade: GRADE(status.pct_done),
    inputs_present: true,
    evidence: `${status.points_done}/${status.points_total} points done (${status.pct_done}%)`,
  });

  // 2. Predictability / sprint health (weight 15) — present only if sprints with data
  const withData = sprints.length;
  if (withData) {
    const avg = Math.round(sprints.reduce((a, s) => a + (s.health_score || 0), 0) / sprints.length);
    subs.push({
      key: "predictability",
      label: "Sprint health",
      weight: 15,
      score: avg,
      grade: GRADE(avg),
      inputs_present: true,
      evidence: `avg health ${avg} over ${withData} sprint(s)`,
    });
  } else {
    subs.push({
      key: "predictability",
      label: "Sprint health",
      weight: 15,
      score: 0,
      grade: "F",
      inputs_present: false,
      note: "no sprints with data",
    });
  }

  // 3. Quality (weight 20) — present if metrics ingested OR debt exists
  {
    const present = !!quality.metrics || quality.tech_debt.total > 0;
    subs.push({
      key: "quality",
      label: "Quality",
      weight: 20,
      score: Math.round(quality.score),
      grade: GRADE(quality.score),
      inputs_present: present,
      evidence: `quality score ${quality.score}, ${quality.tech_debt.open} open debt`,
      note: quality.metrics ? undefined : "no code-coverage metrics ingested",
    });
  }

  // 4. Risk posture (weight 20) — invert risk (higher risk => lower score). Always present.
  {
    const inv = 100 - risk.score;
    subs.push({
      key: "risk",
      label: "Risk posture",
      weight: 20,
      score: inv,
      grade: GRADE(inv),
      inputs_present: true,
      evidence: `risk ${risk.score}/100 (${risk.band})`,
    });
  }

  // 5. Scope discipline (weight 10) — lower creep => higher score. Present if a baseline exists.
  {
    const present = creep.baseline_count > 0;
    const sc = Math.max(0, 100 - Math.min(100, Math.round(creep.creep_pct)));
    subs.push({
      key: "scope",
      label: "Scope discipline",
      weight: 10,
      score: sc,
      grade: GRADE(sc),
      inputs_present: present,
      evidence: `creep ${creep.creep_pct}% over ${creep.baseline_count} baseline items`,
      note: present ? undefined : "no SOW baseline set",
    });
  }

  // 6. Traceability (weight 10) — completeness = 1 - broken/(stories||1). Present if stories.
  {
    const stories = trace.summary.stories || 0;
    const broken = trace.summary.broken_links || 0;
    const ts = stories ? Math.max(0, Math.round((1 - broken / Math.max(stories, 1)) * 100)) : 0;
    subs.push({
      key: "traceability",
      label: "Traceability",
      weight: 10,
      score: ts,
      grade: GRADE(ts),
      inputs_present: stories > 0,
      evidence: `${broken} broken links across ${stories} stories`,
      note: stories ? undefined : "no stories to trace",
    });
  }

  // Overall = weighted avg over inputs_present subs, weights renormalized.
  const present = subs.filter((s) => s.inputs_present);
  const wsum = present.reduce((a, s) => a + s.weight, 0);
  const overall = wsum ? Math.round(present.reduce((a, s) => a + s.score * s.weight, 0) / wsum) : 0;

  // Confidence = share of the weight that had real inputs.
  const totalWeight = subs.reduce((a, s) => a + s.weight, 0);
  const confidence = Math.round((wsum / totalWeight) * 100);

  // DORA / DevOps — best-effort from releases; the rest needs a CI/deploy connector.
  const rels = listReleases();
  const shipped = rels.filter((r) => r.status === "released").length;
  const dora = {
    deployment_frequency: {
      value: shipped,
      unit: "released",
      evidence: `${shipped} of ${rels.length} releases marked released`,
      present: rels.length > 0,
    },
    lead_time_days: { value: null, note: "needs commit→deploy timestamps (connect a CI/deploy source)" },
    change_failure_rate: { value: null, note: "needs deployment + incident data" },
    mttr_hours: { value: null, note: "needs incident data" },
  };

  return {
    overall,
    grade: GRADE(overall),
    confidence,
    subscores: subs,
    dora,
    notes: subs.filter((s) => s.note).map((s) => `${s.label}: ${s.note}`),
  };
}
