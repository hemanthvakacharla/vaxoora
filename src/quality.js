// M5 quality summary. Anti-hallucination: metrics may be null (nothing ingested) — never zero-fill.
import { listTechDebt, listCodeReviews, getQualityMetrics } from "./db.js";

const countBy = (arr, key) => arr.reduce((o, r) => ((o[r[key]] = (o[r[key]] || 0) + 1), o), {});
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const round = (n) => Math.round(n);

export function qualitySummary() {
  const debt = listTechDebt();
  const reviews = listCodeReviews();
  const metrics = getQualityMetrics();

  const open = debt.filter((d) => d.status !== "resolved");
  const tech_debt = {
    total: debt.length,
    open: open.length,
    by_severity: countBy(debt, "severity"),
    by_status: countBy(debt, "status"),
  };
  const code_reviews = {
    total: reviews.length,
    open: reviews.filter((r) => r.status !== "closed").length,
    by_verdict: countBy(reviews, "verdict"),
  };

  let score = 100;
  const notes = [];
  // Deductions from the OPEN subset only — resolved debt must not drag the score.
  score -= 8 * open.filter((d) => d.severity === "high").length;
  score -= 3 * open.filter((d) => d.severity === "med").length;

  if (metrics && metrics.coverage != null) {
    if (metrics.coverage < 50) score -= 20;
    else if (metrics.coverage < 80) score -= 8;
  } else {
    notes.push("no coverage data — post metrics from SonarQube/coverage");
  }
  if (metrics && metrics.duplication != null && metrics.duplication > 10) score -= 10;

  score -= 5 * reviews.filter((r) => /fail|reject|block/i.test(r.verdict || "")).length;

  return { score: clamp(round(score), 0, 100), tech_debt, code_reviews, metrics, notes };
}
