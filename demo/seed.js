// Demo seed — creates the Northwind Loyalty Platform project, writes a realistic Excel of
// user stories, ingests it, and locks the SOW baseline. Offline/deterministic (no API key).
// Run:  npm run demo:seed        (add --grow to simulate a silently-grown story on re-ingest)
import ExcelJS from "exceljs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  listProjects, createProject, setActiveProject,
  upsertWorkItem, snapshotWorkItem, listWorkItems,
  addBaselineItem, listBaseline,
  createRelease, listReleases, addReleaseItem, addStandard, setStandardMet, updateRelease,
  addTechDebt, listTechDebt, updateTechDebt, addCodeReview, listCodeReviews,
  setQualityMetrics, getQualityMetrics, startSyncRun, finishSyncRun, listSyncRuns,
} from "../src/db.js";
import { createBackup, listBackups } from "../src/backup.js";

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
const daysAhead = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const dir = dirname(fileURLToPath(import.meta.url));
const xlsxPath = join(dir, "loyalty-stories.xlsx");
const grow = process.argv.includes("--grow");

// --- The dataset: Northwind Loyalty Platform user stories ---
const HEADERS = ["Key", "Type", "Summary", "Description", "Status", "Sprint", "Assignee", "Story Points", "Parent"];
const STORIES = [
  // --- Epic 1: Loyalty core ---
  ["LOY-1", "epic", "Loyalty core", "Core loyalty program: enrol, accrue, redeem.", "In Progress", "", "Diego Alvarez", "", ""],
  ["LOY-2", "story", "Enrol in loyalty program", "As a shopper I can enrol in the loyalty program with my email and phone.", "Done", "S1", "Sofia Nwosu", 5, "LOY-1"],
  ["LOY-3", "story", "Points accrual on purchase", "As a member I earn points on each qualifying purchase, 1 point per $1.", "In Progress", "S2", "Sofia Nwosu", 8, "LOY-1"],
  ["LOY-4", "story", "Points redemption at checkout", "As a member I can redeem points for a discount at checkout.", "In Progress", "S2", "Diego Alvarez", 8, "LOY-1"],
  ["LOY-5", "story", "Member dashboard (web)", "As a member I can view my points balance, tier, and history on the web dashboard.", "Done", "S3", "Sofia Nwosu", 8, "LOY-1"],
  ["LOY-6", "story", "Email notifications", "As a member I receive email when I earn or redeem points.", "Done", "S1", "Tom Becker", 3, "LOY-1"],
  ["LOY-7", "story", "Admin reporting", "As an admin I can report on enrolment, accrual, and redemption.", "To Do", "S4", "Sofia Nwosu", 5, "LOY-1"],
  ["LOY-8", "story", "Tier upgrades", "As a member I move to Silver/Gold tiers based on annual spend.", "In Progress", "S3", "Diego Alvarez", 5, "LOY-1"],
  ["LOY-13", "story", "Loyalty API rate limiting", "As an operator I need the accrual API protected against abuse.", "Blocked", "S2", "Tom Becker", 5, "LOY-1"],
  ["LOY-9", "story", "Apple Wallet pass", "OUT OF BASELINE — add a scannable Apple Wallet loyalty pass.", "Backlog", "", "", 8, "LOY-1"],
  ["LOY-10", "story", "SMS notifications", "OUT OF BASELINE — send SMS on points earned/redeemed.", "Backlog", "", "", 3, "LOY-1"],
  ["LOY-11", "story", "Referral engine", "OUT OF BASELINE — members refer friends for bonus points.", "Backlog", "", "", 13, "LOY-1"],
  ["LOY-12", "story", "Gamified badges", "OUT OF BASELINE — award badges for milestones.", "Backlog", "", "", 8, "LOY-1"],
  // --- Epic 2: Payments & wallet ---
  ["PAY-1", "epic", "Payments & wallet", "Card vaulting, wallet pay, refunds, fraud and settlement.", "In Progress", "", "Marco Ricci", "", ""],
  ["PAY-2", "story", "Card vaulting", "As a shopper I can securely save a card for faster checkout.", "Done", "S1", "Marco Ricci", 5, "PAY-1"],
  ["PAY-3", "story", "Digital wallet pay", "As a shopper I can pay with Apple Pay or Google Pay.", "Done", "S2", "Marco Ricci", 8, "PAY-1"],
  ["PAY-7", "story", "Settlement reporting", "As finance I can reconcile daily settlement against orders.", "Done", "S2", "Lena Fischer", 5, "PAY-1"],
  ["PAY-4", "story", "Refund & chargeback flow", "As support I can issue refunds and handle chargebacks.", "In Progress", "S3", "Lena Fischer", 8, "PAY-1"],
  ["PAY-5", "story", "Fraud scoring", "As risk I can score transactions and block suspicious ones.", "To Do", "S4", "Lena Fischer", 5, "PAY-1"],
  ["PAY-6", "story", "Payment reconciliation", "As finance I can reconcile provider payouts to the ledger.", "Blocked", "S3", "Marco Ricci", 8, "PAY-1"],
];

// The SOW baseline (what Northwind contracted for) — LOY-9..12 are deliberately NOT here.
const BASELINE = [
  { item: "Program enrolment", sow_ref: "SOW-3.1", phase: "P1" },
  { item: "Points accrual on purchase", sow_ref: "SOW-3.2", phase: "P1" },
  { item: "Points redemption at checkout", sow_ref: "SOW-3.3", phase: "P1" },
  { item: "Member dashboard (web)", sow_ref: "SOW-3.4", phase: "P2" },
  { item: "Email notifications", sow_ref: "SOW-3.5", phase: "P2" },
  { item: "Admin reporting", sow_ref: "SOW-3.6", phase: "P2" },
  { item: "Tier upgrades", sow_ref: "SOW-3.7", phase: "P2" },
  { item: "Card vaulting", sow_ref: "SOW-4.1", phase: "P1" },
  { item: "Digital wallet pay", sow_ref: "SOW-4.2", phase: "P1" },
  { item: "Refund & chargeback flow", sow_ref: "SOW-4.3", phase: "P2" },
  { item: "Fraud scoring", sow_ref: "SOW-4.4", phase: "P2" },
  { item: "Settlement reporting", sow_ref: "SOW-4.5", phase: "P2" },
  { item: "Payment reconciliation", sow_ref: "SOW-4.6", phase: "P3" },
];

// --grow: expand LOY-3's description to trigger silent-growth detection on re-ingest.
// Applied to BOTH the Excel and the ingested rows so the store actually sees the change.
const effectiveStories = () =>
  STORIES.map((r) =>
    grow && r[0] === "LOY-3"
      ? [...r.slice(0, 3), r[3] + " Also apply retroactive points for the prior 90 days and support partner-brand accrual.", ...r.slice(4)]
      : r);

async function writeXlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("stories");
  ws.addRow(HEADERS);
  for (const row of rows) ws.addRow(row);
  await wb.xlsx.writeFile(xlsxPath);
}

function mapRow(r) {
  // mirror the excel adapter's header mapping for the columns we set
  return {
    source: "excel", external_key: r[0], type: r[1], title: r[2], description: r[3],
    status: r[4], sprint: r[5] || null, assignee: r[6] || null,
    story_points: r[7] === "" ? null : Number(r[7]), parent_id: r[8] || null,
  };
}

async function main() {
  const rows = effectiveStories();
  await writeXlsx(rows);
  const name = "Northwind Loyalty Platform";
  const existing = listProjects().find((p) => p.name === name);
  const project = existing || createProject({ name, client: "Northwind Retail Co." });
  setActiveProject(project.id);

  let added = 0, grown = 0;
  for (const r of rows) {
    const wi = upsertWorkItem(mapRow(r));
    const snap = snapshotWorkItem(wi.id);
    if (snap.isFirst) added++; else if (snap.changed) grown++;
  }

  if (listBaseline().length === 0) BASELINE.forEach(addBaselineItem);

  seedGovernance();

  console.log(`Project: ${project.name} (${project.id})`);
  console.log(`Work items: ${listWorkItems().length}  (added ${added}, grown ${grown})`);
  console.log(`Baseline items: ${listBaseline().length}`);
  console.log(`Releases: ${listReleases().length} · Tech-debt: ${listTechDebt().length} · Code reviews: ${listCodeReviews().length} · Sync runs: ${listSyncRuns().length} · Backups: ${listBackups().length}`);
  console.log(`Quality metrics: ${getQualityMetrics() ? "ingested" : "none"}`);
  console.log(`Excel written: ${xlsxPath}`);
  console.log(grow ? "\n--grow: LOY-3 description expanded — /scope/creep now shows a grown item." :
    "\nNext: `npm start`, open http://localhost:3000. The new dashboards (Sprint Health, Risk,\nQuality, Executive, Meeting, Traceability, Backup) are now populated. Paste demo/conversations/\ninto Analyze to fill the risk/decision/follow-up registers too.");
}

// Populates the M3–M7 + E11 dashboards with realistic governance data. Idempotent: each block
// guards on its own emptiness so re-running the seed doesn't duplicate.
function seedGovernance() {
  const byKey = (k) => listWorkItems().find((w) => w.external_key === k);
  const itemsFor = (keys) => keys.map(byKey).filter(Boolean);

  // Make in-progress stories "age" by backdating their last-touch (Sprint Health aging, Risk).
  for (const [key, days] of [["LOY-3", 12], ["LOY-4", 7], ["PAY-4", 9], ["LOY-8", 6]]) {
    const wi = byKey(key);
    if (wi) upsertWorkItem({ source: wi.source, external_key: wi.external_key, type: wi.type, title: wi.title,
      description: wi.description, status: wi.status, sprint: wi.sprint, assignee: wi.assignee,
      story_points: wi.story_points, parent_id: wi.parent_id, updated_at: daysAgo(days) });
  }

  // Releases across the lifecycle: one shipped & green, one in-flight (gate blocked), one planned.
  if (listReleases().length === 0) {
    // v0.9 — shipped: all stories done, required standards met, scope locked → gate READY.
    const v09 = createRelease({ name: "Loyalty v0.9", target_date: daysAgo(14).slice(0, 10), notes: "Beta launch" });
    itemsFor(["LOY-2", "LOY-6", "PAY-2"]).forEach((wi) => addReleaseItem(v09.id, wi.id));
    ["Security review signed off", "Load test passed", "Runbook published"].forEach((c, i) => {
      const s = addStandard(v09.id, { criterion: c, required: i < 2 }); setStandardMet(s.id, { met: true, evidence: "signed 2026-06-20" });
    });
    updateRelease(v09.id, { scope_locked: true, status: "released" });

    // v1.0 — in-flight: mixed stories, required standards unmet → gate NOT READY.
    const v10 = createRelease({ name: "Loyalty v1.0", target_date: daysAhead(21), notes: "First production release" });
    ["Security review signed off", "Load test passed", "Runbook published"].forEach((c, i) => addStandard(v10.id, { criterion: c, required: i < 2 }));
    itemsFor(["LOY-3", "LOY-4", "LOY-5", "LOY-8", "LOY-13"]).forEach((wi) => addReleaseItem(v10.id, wi.id));
    updateRelease(v10.id, { scope_locked: true });

    // Payments v1.0 — planned.
    const pay = createRelease({ name: "Payments v1.0", target_date: daysAhead(42), notes: "Wallet + refunds GA" });
    ["PCI scope reviewed", "Fraud rules signed off"].forEach((c) => addStandard(pay.id, { criterion: c, required: true }));
    itemsFor(["PAY-2", "PAY-3", "PAY-7", "PAY-4", "PAY-6"]).forEach((wi) => addReleaseItem(pay.id, wi.id));
  }

  // Engineering quality (Quality dashboard, Risk delivery signals).
  if (listTechDebt().length === 0) {
    addTechDebt({ title: "Hardcoded points multiplier", area: "accrual", severity: "med", effort: "S", note: "Move to config" });
    addTechDebt({ title: "Potential SQL injection in report filter", area: "reporting", effort: "M" }); // auto-classified high (security)
    addTechDebt({ title: "N+1 query in points accrual", area: "accrual", severity: "med", effort: "M" });
    addTechDebt({ title: "Missing rate limit on redemption API", area: "loyalty-api", severity: "high", effort: "M" });
    addTechDebt({ title: "Flaky Apple Pay integration test", area: "payments", severity: "med", effort: "S" });
    addTechDebt({ title: "No pagination on admin reporting", area: "reporting", severity: "low", effort: "M" });
    const resolved = addTechDebt({ title: "Deprecated date library", area: "core", severity: "low", effort: "S" });
    updateTechDebt(resolved.id, { status: "resolved" }); // shows resolved-not-penalized in the score
  }
  if (listCodeReviews().length === 0) {
    addCodeReview({ pr_ref: "PR-142", repo: "loyalty-api", work_item_key: "LOY-3", verdict: "approved", findings: [], status: "closed" });
    addCodeReview({ pr_ref: "PR-148", repo: "loyalty-api", work_item_key: "LOY-4", verdict: "changes_requested",
      findings: [{ file: "redeem.js", severity: "high", summary: "Missing balance check before redemption" }], status: "open" });
    addCodeReview({ pr_ref: "PR-151", repo: "payments", work_item_key: "PAY-3", verdict: "approved", findings: [], status: "closed" });
    addCodeReview({ pr_ref: "PR-155", repo: "payments", work_item_key: "PAY-4", verdict: "changes_requested",
      findings: [{ file: "refund.js", severity: "med", summary: "Handle partial-refund rounding" }], status: "open" });
    addCodeReview({ pr_ref: "PR-160", repo: "loyalty-api", work_item_key: "LOY-5", verdict: "approved", findings: [], status: "closed" });
  }
  if (!getQualityMetrics()) setQualityMetrics({ coverage: 71, tests: 168, complexity: 6.8, duplication: 3.6, smells: 19, tech_debt_hours: 42 });

  // Sync-run history (Sync dashboard recent runs).
  if (listSyncRuns().length === 0) {
    for (const [source, added, changed] of [["jira", 19, 4], ["ado", 8, 2], ["jira", 0, 3]]) {
      const r = startSyncRun({ source, mode: "incremental" });
      finishSyncRun(r.id, { status: "ok", added, changed });
    }
  }

  // One backup so the Backup dashboard isn't empty (best-effort; VACUUM INTO writes data/backups/).
  if (listBackups().length === 0) { try { createBackup(); } catch { /* backups dir unavailable — skip */ } }
}

main();
