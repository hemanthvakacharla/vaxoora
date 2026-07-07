// Risk & forecast (M4). Pure math over existing modules — every factor/field cites the real number
// it came from (an "evidence" string). Where a value can't be computed, return null + a note.
// No LLM here; the narrative (reports.js) may only restate these numbers.
import { computeCreep } from "./scope.js";
import { statusRollup, releaseReadiness } from "./deliveryReports.js";
import { allSprintHealth } from "./sprintHealth.js";
import { load, listReleases } from "./db.js";

const DAY = 86400000, SPRINT_DAYS = 14;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function riskAssessment() {
  const creep = computeCreep();
  const sprints = allSprintHealth();
  const status = statusRollup();
  const factors = [];

  // 1. scope_creep
  {
    const value = creep.creep_pct;
    const severity = value > 30 ? "high" : value > 10 ? "med" : "low";
    const points = severity === "high" ? 30 : severity === "med" ? 15 : 0;
    factors.push({ key: "scope_creep", label: "Scope creep", value, severity, points,
      evidence: `scope creep ${Math.round(value)}% vs baseline (${creep.baseline_count} items)` });
  }
  // 2. blocked
  {
    const value = sprints.reduce((sum, s) => sum + s.blocked, 0);
    const severity = value >= 3 ? "high" : value >= 1 ? "med" : "low";
    const points = severity === "high" ? 25 : severity === "med" ? 12 : 0;
    factors.push({ key: "blocked", label: "Blocked items", value, severity, points,
      evidence: `${value} blocked item(s) across sprints` });
  }
  // 3. aging
  {
    const value = sprints.reduce((sum, s) => sum + s.aging.length, 0);
    const severity = value >= 3 ? "high" : value >= 1 ? "med" : "low";
    const points = severity === "high" ? 20 : severity === "med" ? 10 : 0;
    factors.push({ key: "aging", label: "Aging in-progress", value, severity, points,
      evidence: `${value} aging in-progress item(s)` });
  }
  // 4. open_risks
  {
    const value = load().risks.length;
    const severity = value >= 5 ? "high" : value >= 1 ? "med" : "low";
    const points = severity === "high" ? 15 : severity === "med" ? 8 : 0;
    factors.push({ key: "open_risks", label: "Open risks", value, severity, points,
      evidence: `${value} open risk(s) in register` });
  }
  // 5. release_readiness — releases with a target_date that are not ready
  {
    const notReady = listReleases()
      .filter((r) => r.target_date)
      .filter((r) => releaseReadiness(r.id)?.ready === false);
    const value = notReady.length;
    const severity = value >= 1 ? "high" : "low";
    const points = severity === "high" ? 15 : 0;
    factors.push({ key: "release_readiness", label: "Releases not ready", value, severity, points,
      evidence: value ? `not ready: ${notReady.map((r) => r.name).join(", ")}` : "all dated releases ready or none dated" });
  }
  // 6. delivery_gap
  {
    const value = status.pct_done;
    const severity = value < 40 ? "high" : value < 70 ? "med" : "low";
    const points = severity === "high" ? 15 : severity === "med" ? 8 : 0;
    factors.push({ key: "delivery_gap", label: "Delivery gap", value, severity, points,
      evidence: `only ${value}% of points done` });
  }

  const score = clamp(Math.round(factors.reduce((sum, f) => sum + f.points, 0)), 0, 100);
  const band = score >= 60 ? "high" : score >= 30 ? "medium" : "low";
  return { score, band, factors, generated_from: { creep, status } };
}

export function forecast() {
  const status = statusRollup();
  const remaining_points = Math.max(0, status.points_total - status.points_done);
  const vels = allSprintHealth().map((s) => s.velocity).filter((v) => v > 0);
  const velocity_per_sprint = vels.length ? Math.round(vels.reduce((a, b) => a + b, 0) / vels.length) : null;
  const notes = [];
  let sprints_remaining = null, projected_completion = null, confidence = "low";
  if (velocity_per_sprint) {
    sprints_remaining = Math.ceil(remaining_points / velocity_per_sprint);
    projected_completion = new Date(Date.now() + sprints_remaining * SPRINT_DAYS * DAY).toISOString().slice(0, 10);
    confidence = vels.length >= 3 ? "high" : vels.length >= 2 ? "med" : "low";
  } else {
    notes.push("no completed velocity yet — forecast needs at least one sprint with done points");
  }
  if (remaining_points === 0 && status.points_total > 0) notes.push("all pointed work is done");
  return {
    remaining_points, velocity_per_sprint, sprints_remaining, projected_completion, confidence,
    basis: velocity_per_sprint ? `avg ${velocity_per_sprint} pts/sprint over ${vels.length} sprint(s)` : "insufficient data",
    notes,
  };
}
