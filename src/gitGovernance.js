// Git & PR governance (M12). Extends the repo connector + traceability.
// ANTI-HALLUCINATION: no repo connector => commits/PRs are EMPTY, every metric 0/null with a
// "connect a repo" note. Linkage is computed only against real work-item keys (extractKeys).
import { getAdapter, listConnectors } from "./adapters/index.js";
import { extractKeys } from "./traceability.js";
import { listWorkItems } from "./db.js";

const CONVENTIONAL = /^(feat|fix|chore|docs|refactor|test|build|ci|perf|style|revert)(\([^)]+\))?!?:/i;
const pctOf = (n, d) => d ? Math.round((n / d) * 100) : 0;

// PURE, TESTABLE helpers.
export function commitStats(commits, knownKeys) {
  const total = commits.length;
  const linked = commits.filter(c => extractKeys(c.title, knownKeys).length > 0).length;
  const conventional = commits.filter(c => CONVENTIONAL.test(String(c.title || ""))).length;
  return { total, linked, orphan: total - linked, conventional, linked_pct: pctOf(linked, total), conventional_pct: pctOf(conventional, total) };
}

export function prStats(prs, knownKeys) {
  const total = prs.length;
  const linked = prs.filter(p => extractKeys(p.title, knownKeys).length > 0).length;
  const no_reviewers = prs.filter(p => (p.reviewers ?? 0) === 0).length;
  const drafts = prs.filter(p => p.is_draft).length;
  return { total, linked, unlinked: total - linked, linked_pct: pctOf(linked, total), no_reviewers, reviewer_coverage_pct: pctOf(total - no_reviewers, total), drafts };
}

// Score (0-100): average of the linkage/quality signals we actually have (skip PR-only signals
// when there are no PRs).
export function gitScore(cs, ps) {
  const parts = [];
  if (cs.total) { parts.push(cs.linked_pct); parts.push(cs.conventional_pct); }
  if (ps.total) { parts.push(ps.linked_pct); parts.push(ps.reviewer_coverage_pct); }
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
}

export async function gitGovernance() {
  const connected = listConnectors().some(c => c.source === "repo" && c.configured);
  const knownKeys = new Set();
  for (const w of listWorkItems()) { knownKeys.add(String(w.external_key).toUpperCase()); knownKeys.add(String(w.external_key)); }
  let commits = [], prs = [], notes = [];
  if (connected) {
    try { commits = await getAdapter("repo").pullCommits({}); } catch (e) { notes.push("commits: " + String(e.message || e)); }
    try { prs = await getAdapter("repo").pullPullRequests(); } catch (e) { notes.push("pull requests: " + String(e.message || e)); }
  } else {
    notes.push("no repo connector configured — connect ADO Git or set GIT_REPO_PATH to populate Git governance");
  }
  const cs = commitStats(commits, knownKeys), ps = prStats(prs, knownKeys);
  return {
    connected, score: gitScore(cs, ps), commits: cs, prs: ps,
    orphan_commits: commits.filter(c => extractKeys(c.title, knownKeys).length === 0).slice(0, 20).map(c => ({ id: String(c.id).slice(0, 10), title: c.title })),
    notes,
  };
}
