import { governanceScorecard } from "./governanceScore.js";
import { riskAssessment, forecast } from "./riskForecast.js";
import { allSprintHealth } from "./sprintHealth.js";
import { statusRollup, releaseReadiness } from "./deliveryReports.js";
import { qualitySummary } from "./quality.js";
import { buildTraceability } from "./traceability.js";
import { computeCreep } from "./scope.js";
import { listReleases, load, listWorkItems } from "./db.js";

export async function buildContext(){  // compact, real facts — the ONLY thing the copilot may use
  const sc = await governanceScorecard(); const risk = riskAssessment(); const fc = forecast();
  const sprints = allSprintHealth(); const status = statusRollup(); const quality = qualitySummary();
  const trace = await buildTraceability(); const releases = listReleases();
  const creep = computeCreep(); const regs = load(); const items = listWorkItems();
  const notReady = releases.filter(r => { const rr = releaseReadiness(r.id); return rr && !rr.ready; }).map(r=>r.name);
  const ready = releases.filter(r => { const rr = releaseReadiness(r.id); return rr && rr.ready; }).map(r=>r.name);
  const topRisk = (risk.factors||[]).filter(f=>f.points>0).sort((a,b)=>b.points-a.points)[0] || null;
  const blocked = sprints.reduce((a,s)=>a+(s.blocked||0),0);
  const aging = sprints.reduce((a,s)=>a+((s.aging||[]).length),0);
  // weakest / strongest scored area — only over sub-scores that actually had inputs
  const scored = (sc.subscores||[]).filter(s=>s.inputs_present);
  const weakest = scored.length ? scored.reduce((a,s)=>s.score<a.score?s:a) : null;
  const strongest = scored.length ? scored.reduce((a,s)=>s.score>a.score?s:a) : null;
  const d = sc.dora || {};
  return { grade:sc.grade, overall:sc.overall, confidence:sc.confidence,
    delivery_pct:status.pct_done, points_done:status.points_done, points_total:status.points_total,
    work_items: items.length, at_risk_stories: status.at_risk,
    risk_score:risk.score, risk_band:risk.band, top_risk: topRisk?topRisk.evidence:null,
    forecast: fc.projected_completion, velocity: fc.velocity_per_sprint,
    blocked_total:blocked, aging_total:aging, sprint_count:sprints.length,
    quality_score:quality.score, open_debt:quality.tech_debt.open, has_quality_metrics: !!quality.metrics,
    coverage: quality.metrics?.coverage ?? null,
    broken_links: trace.summary.broken_links, stories: trace.summary.stories,
    commits: trace.summary.commits, prs: trace.summary.prs,
    releases_ready: ready, releases_not_ready: notReady, open_risks: status.at_risk,
    scope_creep_pct: Math.round(creep.creep_pct), baseline_count: creep.baseline_count, grown_count: creep.grown_count, out_of_baseline: creep.out_count,
    commitments: regs.commitments.length, decisions: regs.decisions.length, register_risks: regs.risks.length, followups: regs.followups.length, review_queue: regs.review.length,
    deployments: d.deployment_frequency?.present ? d.deployment_frequency.value : null,
    dora_available: !!(d.deployment_frequency?.present),
    weakest_area: weakest ? `${weakest.label} (${weakest.grade}, ${weakest.score}/100)` : null,
    strongest_area: strongest ? `${strongest.label} (${strongest.grade}, ${strongest.score}/100)` : null };
}

// Operational intent → point the user at the view that performs it. Matches an action/nav cue AND a
// topic; returns the view key (matches the UI router) + a label + a one-line how-to. null otherwise.
const OPS = [
  { view:"connectors", label:"Open Connectors", how:"ingest Excel or pull from Jira / Azure DevOps there", kw:/ingest|import|excel|pull|connect|jira|azure|ado|integration|repo/ },
  { view:"sync",        label:"Open Sync",       how:"run a sync now, set the interval, or pause refresh there", kw:/sync|refresh|schedule|pause|resume/ },
  { view:"releases",    label:"Open Releases",   how:"plan a release, add stories, lock scope and set readiness standards there", kw:/release|ship|deploy|readiness|standard|lock scope|plan/ },
  { view:"scope",       label:"Open Scope",      how:"add SOW baseline items and review scope deltas there", kw:/baseline|sow|scope item|scope delta|contracted/ },
  { view:"quality",     label:"Open Quality",    how:"add tech debt, log code reviews or post coverage metrics there", kw:/tech.?debt|code.?review|coverage|sonar|metric|complexity|duplication/ },
  { view:"analyzer",    label:"Open Analyzer",   how:"paste an email, chat or transcript to extract commitments, scope, decisions and risks there", kw:/analy[sz]e|paste|transcript|email|extract|conversation/ },
  { view:"registers",   label:"Open Registers",  how:"accept or reject items in the review queue there", kw:/accept|reject|review queue|approve|commitment|decision|follow.?up/ },
  { view:"board",       label:"Open Boards",     how:"create items and drag cards between columns to change state there", kw:/board|kanban|card|transition|move|add (a )?(story|bug|task|epic)/ },
  { view:"agents",      label:"Open AI Agents",  how:"emit an event, watch the cascade or enable/disable agents there", kw:/agent|emit|event|cascade|edos|enable|disable/ },
  { view:"backup",      label:"Open Backup",     how:"create a snapshot, prune old ones or read restore steps there", kw:/backup|snapshot|restore|vacuum/ },
  { view:"projects",    label:"Open Projects",   how:"create, switch or activate a project there", kw:/project|tenant|switch|new project|activate/ },
  { view:"plugins",     label:"Open Plugins",    how:"see loaded plugins and the functions they register there", kw:/plugin|extension/ },
  { view:"git",         label:"Open Git Governance", how:"see commit and PR linkage once a repo is connected there", kw:/commit|pull request|\bpr\b|reviewer|conventional/ },
];
const ACTION_CUE = /\b(how (do|can|to)|where|take me|go to|open|show me|add|create|make|new|plan|lock|ingest|import|pull|connect|sync|analy[sz]e|post|upload|enable|disable|emit|switch|delete|remove|move|transition|backup|restore|accept|reject|set up|setup|configure)\b/;
function routeOperation(q){
  if (!ACTION_CUE.test(q)) return null;
  const hit = OPS.find(o => o.kw.test(q));
  return hit ? { view: hit.view, label: hit.label, how: hit.how } : null;
}

// Deterministic intent router — always available, no API key needed. Returns {answer, evidence[], confidence, source:"grounded", action?}.
export function answerFromContext(question, c){
  const q = String(question||"").toLowerCase(); const ev = [];
  const push = (s)=>ev.push(s);

  // 1) Operational / navigational intent — point at the view that does it (or does it).
  const op = routeOperation(q);
  if (op) {
    push(`view: ${op.view}`);
    return { answer: `You can ${op.how}.`, evidence: ev, confidence: 100, source: "grounded", action: { view: op.view, label: op.label } };
  }

  // 2) Metric questions — answered from captured dashboard facts.
  let answer;
  if (/scope|creep|baseline|grown/.test(q)) { answer = `Scope creep is ${c.scope_creep_pct}% over ${c.baseline_count} baseline item(s); ${c.grown_count} grew silently, ${c.out_of_baseline} out-of-baseline ask(s).`; push(`creep ${c.scope_creep_pct}%`); }
  else if (/dora|devops|deployment|lead time|mttr|failure rate/.test(q)) { answer = c.dora_available ? `${c.deployments} release(s) shipped. Lead time, change-failure rate and MTTR need a CI/deploy connector.` : `DORA needs a CI/deploy connector — none linked yet, so only shipped-release count is known.`; push(c.dora_available?`${c.deployments} shipped`:"no CI/deploy connector"); }
  else if (/weak|worst|lowest|improve|focus/.test(q)) { answer = c.weakest_area ? `Weakest scored area: ${c.weakest_area}. Strongest: ${c.strongest_area}.` : `No sub-scores have inputs yet — ingest data first.`; if(c.weakest_area)push(`weakest ${c.weakest_area}`); }
  else if (/strong|best|highest/.test(q)) { answer = c.strongest_area ? `Strongest scored area: ${c.strongest_area}.` : `No sub-scores have inputs yet.`; if(c.strongest_area)push(`strongest ${c.strongest_area}`); }
  else if (/commitment|decision|register|action item|follow.?up|owe/.test(q)) { answer = `Registers: ${c.commitments} commitment(s), ${c.decisions} decision(s), ${c.register_risks} risk(s), ${c.followups} follow-up(s). ${c.review_queue} item(s) await human review.`; push(`${c.review_queue} in review queue`); }
  else if (/work item|backlog|stor(y|ies)|how many/.test(q)) { answer = `${c.work_items} work item(s), ${c.stories} stor(y/ies) traced, ${c.at_risk_stories} at risk.`; push(`${c.work_items} work items`); }
  else if (/risk|danger|concern/.test(q)) { answer = `Delivery risk is ${c.risk_score}/100 (${c.risk_band}).` + (c.top_risk?` Top driver: ${c.top_risk}.`:""); push(`risk ${c.risk_score}/100`); if(c.top_risk)push(c.top_risk); }
  else if (/release|ready|ship|deploy|go.?no.?go/.test(q)) { answer = c.releases_not_ready.length?`${c.releases_not_ready.length} release(s) not ready: ${c.releases_not_ready.join(", ")}.`:`All planned releases pass the gate.`; if(c.releases_ready.length)answer+=` Ready: ${c.releases_ready.join(", ")}.`; push(`${c.releases_ready.length} ready, ${c.releases_not_ready.length} blocked`); }
  else if (/sprint|velocity|blocked|aging|wip/.test(q)) { answer = `Across ${c.sprint_count} sprint(s): ${c.blocked_total} blocked, ${c.aging_total} aging. Velocity ${c.velocity??"—"} pts/sprint.`; push(`${c.blocked_total} blocked, ${c.aging_total} aging`); }
  else if (/forecast|when|eta|finish|complete by|predict/.test(q)) { answer = c.forecast?`Projected completion ${c.forecast} at ${c.velocity} pts/sprint.`:`Not enough velocity data to forecast yet.`; push(c.forecast?`ETA ${c.forecast}`:"no velocity signal"); }
  else if (/quality|debt|coverage|test/.test(q)) { answer = `Quality score ${c.quality_score}, ${c.open_debt} open tech-debt item(s)` + (c.coverage!=null?`, coverage ${c.coverage}%.`:`. No coverage metrics ingested yet.`); push(`quality ${c.quality_score}, ${c.open_debt} debt`); }
  else if (/trace|link|gap/.test(q)) { answer = `${c.broken_links} broken traceability link(s) across ${c.stories} stories (${c.commits} commits, ${c.prs} PRs).`; push(`${c.broken_links} broken links`); }
  else if (/delivery|progress|done|status|how.?are|overall|health|grade|score/.test(q)) { answer = `Governance grade ${c.grade} (${c.overall}/100). Delivery ${c.delivery_pct}% (${c.points_done}/${c.points_total} pts). Risk ${c.risk_band}.`; push(`grade ${c.grade}, delivery ${c.delivery_pct}%`); }
  else { answer = `Governance grade ${c.grade} (${c.overall}/100), delivery ${c.delivery_pct}%, risk ${c.risk_band}, scope creep ${c.scope_creep_pct}%. Ask about risk, releases, sprints, quality, scope, DORA, registers or traceability — or ask how to do something and I'll point you to the right view.`; push(`grade ${c.grade}`); }
  return { answer, evidence: ev, confidence: c.confidence ?? 100, source: "grounded" };
}
