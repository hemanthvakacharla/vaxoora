// Healthcare ETL seed — creates the "Healthcare ETL Lakehouse" project from the
// healthcare-etl-pack knowledge pack: writes a realistic Excel of epics/user stories
// across the 4 domains (Claims, Epic/Clarity, FHIR, Credentialing) + the PHI/lakehouse
// foundation, ingests it, locks the SOW baseline, and populates the governance dashboards
// (releases, tech-debt, code reviews, quality, sync). Offline/deterministic (no API key).
// Run:  node --env-file-if-exists=.env demo/seed-healthcare.js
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
const xlsxPath = join(dir, "healthcare-stories.xlsx");

// --- The dataset: healthcare lakehouse user stories (work backwards from the report) ---
const HEADERS = ["Key", "Type", "Summary", "Description", "Status", "Sprint", "Assignee", "Story Points", "Parent"];
const STORIES = [
  // --- Epic FND: Lakehouse & PHI foundation (medallion + ABC + HIPAA controls) ---
  ["FND-1", "epic", "Lakehouse & PHI foundation", "Medallion platform, ABC control plane, and HIPAA/PHI controls every domain slice builds on.", "In Progress", "", "Priya Menon", "", ""],
  ["FND-2", "story", "Medallion platform provisioning", "As a platform engineer I provision Bronze/Silver/Gold zones on Snowflake with CMK encryption at rest and TLS in transit.", "Done", "S1", "Priya Menon", 8, "FND-1"],
  ["FND-3", "story", "ABC audit control plane", "As a platform engineer every task runs in the ABC wrapper: run_audit/task_audit RUNNING→SUCCESS, rows_in/out/rejected + git_sha, OpenLineage emitted.", "Done", "S1", "Priya Menon", 8, "FND-1"],
  ["FND-4", "story", "PHI access audit log", "As compliance I require every read of phi_class in (limited,full) to write abc.phi_access_log (who/what/when/rows/purpose).", "In Progress", "S2", "Arjun Rao", 5, "FND-1"],
  ["FND-5", "story", "De-identification zone", "As compliance the HIPAA-18 direct identifiers are removed/tokenized crossing into the de-id zone; deid_method recorded in meta.dataset.", "In Progress", "S2", "Arjun Rao", 8, "FND-1"],
  ["FND-6", "story", "Metadata catalog & manifests", "As a data engineer one YAML manifest per dataset registers meta.dataset/meta.column with PHI tags; catalog seeded on deploy.", "Done", "S1", "Sam Okafor", 5, "FND-1"],
  ["FND-7", "story", "CI gates", "As a lead the CI blocks a merge unless manifest valid, declared sources ⊇ actual reads, de-id test green, naming lint passes, run-twice idempotent.", "In Progress", "S3", "Sam Okafor", 5, "FND-1"],
  ["FND-8", "story", "Consent & sensitive-category filter", "As compliance datasets with consent_required=true (42 CFR Part 2, behavioral) apply the meta.consent_rule filter before general analytics.", "To Do", "S4", "Arjun Rao", 5, "FND-1"],
  ["FND-9", "story", "Break-glass PHI access", "OUT OF BASELINE — time-boxed, justified, alerted emergency PHI access.", "Backlog", "", "", 3, "FND-1"],

  // --- Epic CLM: Claims & Billing slice (revenue cycle) ---
  ["CLM-1", "epic", "Claims & Billing slice", "EDI 837/835 → denial, AR aging, and clean-claim analytics with zero-tolerance money balance.", "In Progress", "", "Sam Okafor", "", ""],
  ["CLM-2", "story", "EDI 837 claim parser (Bronze)", "As a data engineer I parse 837 envelopes (ISA/GS/ST) and HL loops 2000/2300/2400 into bronze.edi_837_parsed with ICD-10/CPT codes.", "Done", "S2", "Sam Okafor", 8, "CLM-1"],
  ["CLM-3", "story", "EDI 835 ERA parser (Bronze)", "As a data engineer I parse 835 BPR/TRN/CLP/CAS/SVC into bronze.edi_835_parsed and decode CARC/RARC denial reasons.", "Done", "S2", "Sam Okafor", 8, "CLM-1"],
  ["CLM-4", "story", "Silver conform: claim / remittance / adjustment", "As a data engineer I build slv.claim, slv.remittance, slv.remit_adjustment (CARC) and tokenize member_id per de-id rules.", "In Progress", "S3", "Nadia Haddad", 8, "CLM-1"],
  ["CLM-5", "story", "gold.fct_claim_denial + Denial Management dashboard", "As billing ops I see denials by payer and CARC group at claim×CARC×month grain: denial_rate, denied_amt, appeal_recovery_amt.", "In Progress", "S3", "Nadia Haddad", 8, "CLM-1"],
  ["CLM-6", "story", "gold.fct_ar_aging + DSO / AR Aging", "As revenue cycle I see open balance bucketed 0-30/31-60/61-90/90+ by payer with a daily snapshot and DSO.", "To Do", "S4", "Nadia Haddad", 8, "CLM-1"],
  ["CLM-7", "story", "gold.fct_clean_claim + Clean Claim Rate", "As billing ops I see first-pass accepted / total submitted from 999/277CA acks.", "To Do", "S4", "Sam Okafor", 5, "CLM-1"],
  ["CLM-8", "story", "Money control totals (zero tolerance)", "As compliance the claims money balance ties out: 835 BPR = Σ CLP paid, zero tolerance, FAIL=BLOCK.", "In Progress", "S3", "Sam Okafor", 3, "CLM-1"],
  ["CLM-9", "story", "Claim Denial Prediction (ML)", "OUT OF BASELINE — pre-submission likelihood a claim will be denied → ml.claim_denial_score.", "Backlog", "", "", 8, "CLM-1"],

  // --- Epic EPC: Epic Ecosystem & Clarity slice ---
  ["EPC-1", "epic", "Epic Clarity slice", "Chronicles→Clarity extracts → inpatient stay, ED throughput, and OR utilization marts.", "In Progress", "", "Lena Fischer", "", ""],
  ["EPC-2", "story", "Chronicles→Clarity extract ingestion (Bronze)", "As a data engineer I land nightly Clarity extracts (PAT_ENC_HSP, HSP_ACCOUNT, CLARITY_ADT, OR_LOG) preserving source + audit cols.", "Done", "S2", "Lena Fischer", 5, "EPC-1"],
  ["EPC-3", "story", "Silver encounter & hospital account conform", "As a data engineer I conform slv.encounter_hsp and slv.hsp_account keyed on pat_enc_csn_id with DRG and LOS.", "In Progress", "S3", "Lena Fischer", 8, "EPC-1"],
  ["EPC-4", "story", "gold.fct_inpatient_stay + LOS/Readmission dashboard", "As clinical ops I see avg LOS by DRG and 30-day readmission rate to avoid CMS penalties.", "In Progress", "S3", "Diego Alvarez", 8, "EPC-1"],
  ["EPC-5", "story", "gold.fct_ed_throughput + ED Throughput", "As ED leadership I see door-to-doc, dwell, and LWBS rate from ED encounters + HL7 ADT A04/A03.", "To Do", "S4", "Diego Alvarez", 8, "EPC-1"],
  ["EPC-6", "story", "gold.fct_or_utilization + OR Utilization", "As perioperative leadership I see block-use %, turnaround, and cancel rate from OR_LOG.", "Blocked", "S3", "Diego Alvarez", 5, "EPC-1"],
  ["EPC-7", "story", "Readmission Risk (ML)", "OUT OF BASELINE — 30-day readmission probability at admission → ml.readmission_risk.", "Backlog", "", "", 13, "EPC-1"],

  // --- Epic FHR: Interoperability & FHIR slice ---
  ["FHR-1", "epic", "Interoperability & FHIR slice", "HL7 v2 + FHIR R4 ingestion → record-match, portal engagement, and SQL-on-FHIR serving.", "In Progress", "", "Tom Becker", "", ""],
  ["FHR-2", "story", "HL7 v2 ingestion via Mirth Connect (Bronze)", "As an integration engineer I parse and route ADT/ORU/SIU messages (MSH/PID/PV1/OBX) into Bronze in real time.", "Done", "S2", "Tom Becker", 8, "FHR-1"],
  ["FHR-3", "story", "FHIR R4 bundle ingestion", "As a data engineer I ingest US Core Patient/Encounter/Observation/Condition bundles resolving references.", "In Progress", "S3", "Tom Becker", 8, "FHR-1"],
  ["FHR-4", "story", "gold.fct_record_match + Continuity of Care", "As clinical informatics I see external-record match/merge rate and duplicate tests avoided via the MPI.", "To Do", "S4", "Tom Becker", 8, "FHR-1"],
  ["FHR-5", "story", "gold.fct_api_engagement + Patient Portal engagement", "As product I see FHIR API requests by app and resource type from AuditEvent logs (Info-Blocking compliance).", "To Do", "S4", "Marco Ricci", 5, "FHR-1"],
  ["FHR-6", "story", "SQL-on-FHIR v2 ViewDefinition serving", "As an analyst I query flattened FHIR via SQL-on-FHIR v2 ViewDefinitions instead of raw JSON (2026 upgrade).", "Blocked", "S4", "Marco Ricci", 8, "FHR-1"],
  ["FHR-7", "story", "SMART on FHIR / TEFCA exchange", "OUT OF BASELINE — national query-based exchange via TEFCA + SMART app auth.", "Backlog", "", "", 13, "FHR-1"],

  // --- Epic CRD: Provider Credentialing slice ---
  ["CRD-1", "epic", "Provider Credentialing slice", "NPPES/registry feeds → license-expiry tracking, NPI audit, and sanction screening (PSV).", "In Progress", "", "Priya Menon", "", ""],
  ["CRD-2", "story", "NPPES / registry feed ingestion (Bronze)", "As a data engineer I land NPPES (NPI, taxonomy), OIG LEIE, and SAM.gov feeds into Bronze.", "Done", "S2", "Priya Menon", 5, "CRD-1"],
  ["CRD-3", "story", "gold.fct_credential_expiry + License Expiration Tracker", "As credentialing I see days-to-expiry for medical license, DEA, and board cert so no care is delivered under a lapsed credential.", "In Progress", "S3", "Nadia Haddad", 5, "CRD-1"],
  ["CRD-4", "story", "gold.fct_npi_audit + Provider Directory / NPI Audit", "As compliance I see internal-vs-NPPES field mismatches and sanction flags to avoid ghost-network fines.", "To Do", "S4", "Nadia Haddad", 8, "CRD-1"],
  ["CRD-5", "story", "OIG LEIE / SAM sanction screening (PSV)", "As compliance every provider is primary-source verified against the issuing authority, not a copy.", "In Progress", "S3", "Arjun Rao", 5, "CRD-1"],
  ["CRD-6", "story", "Provider Sanction / Entity Match (ML)", "OUT OF BASELINE — fuzzy name/NPI/address match of internal providers to sanction records → ml.sanction_match_score.", "Backlog", "", "", 8, "CRD-1"],
];

// The SOW baseline — the P1/P2 committed foundation + reporting slices. The OUT-OF-BASELINE
// stories (ML models, TEFCA, break-glass) are deliberately NOT here → scope-creep detection.
const BASELINE = [
  { item: "Medallion platform provisioning", sow_ref: "SOW-1.1", phase: "P1" },
  { item: "ABC audit control plane", sow_ref: "SOW-1.2", phase: "P1" },
  { item: "PHI access audit log", sow_ref: "SOW-1.3", phase: "P1" },
  { item: "De-identification zone", sow_ref: "SOW-1.4", phase: "P1" },
  { item: "Metadata catalog & manifests", sow_ref: "SOW-1.5", phase: "P1" },
  { item: "CI gates", sow_ref: "SOW-1.6", phase: "P2" },
  { item: "Denial Management (fct_claim_denial)", sow_ref: "SOW-2.1", phase: "P1" },
  { item: "DSO / AR Aging", sow_ref: "SOW-2.2", phase: "P2" },
  { item: "Clean Claim Rate", sow_ref: "SOW-2.3", phase: "P2" },
  { item: "LOS & Readmission", sow_ref: "SOW-3.1", phase: "P2" },
  { item: "ED Throughput", sow_ref: "SOW-3.2", phase: "P2" },
  { item: "OR Utilization", sow_ref: "SOW-3.3", phase: "P3" },
  { item: "Continuity of Care (record match)", sow_ref: "SOW-4.1", phase: "P2" },
  { item: "Patient Portal / API Engagement", sow_ref: "SOW-4.2", phase: "P3" },
  { item: "License Expiration Tracker", sow_ref: "SOW-5.1", phase: "P2" },
  { item: "Provider Directory / NPI Audit", sow_ref: "SOW-5.2", phase: "P3" },
];

async function writeXlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("stories");
  ws.addRow(HEADERS);
  for (const row of rows) ws.addRow(row);
  await wb.xlsx.writeFile(xlsxPath);
}

function mapRow(r) {
  return {
    source: "excel", external_key: r[0], type: r[1], title: r[2], description: r[3],
    status: r[4], sprint: r[5] || null, assignee: r[6] || null,
    story_points: r[7] === "" ? null : Number(r[7]), parent_id: r[8] || null,
  };
}

async function main() {
  await writeXlsx(STORIES);
  const name = "Healthcare ETL Lakehouse";
  const existing = listProjects().find((p) => p.name === name);
  const project = existing || createProject({ name, client: "Meridian Health System" });
  setActiveProject(project.id);

  let added = 0, grown = 0;
  for (const r of STORIES) {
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
  console.log(`\nNext: switch the header dropdown to "${name}" and the Sprint Health, Risk, Quality,\nExecutive, Meeting, Traceability, and Backup dashboards are populated.`);
}

// Populates the governance dashboards with realistic healthcare data. Idempotent per-block.
function seedGovernance() {
  const byKey = (k) => listWorkItems().find((w) => w.external_key === k);
  const itemsFor = (keys) => keys.map(byKey).filter(Boolean);

  // Age in-progress stories by backdating last-touch (Sprint Health aging, Risk).
  for (const [key, days] of [["CLM-4", 11], ["CLM-5", 8], ["EPC-4", 6], ["FHR-3", 9], ["CRD-3", 7], ["EPC-6", 14]]) {
    const wi = byKey(key);
    if (wi) upsertWorkItem({ source: wi.source, external_key: wi.external_key, type: wi.type, title: wi.title,
      description: wi.description, status: wi.status, sprint: wi.sprint, assignee: wi.assignee,
      story_points: wi.story_points, parent_id: wi.parent_id, updated_at: daysAgo(days) });
  }

  // Releases across the lifecycle: one shipped & green, one in-flight (gate blocked), one planned.
  if (listReleases().length === 0) {
    // Claims Slice v1.0 — shipped: parsers + denial dashboard done, PHI/parity standards met → gate READY.
    const claims = createRelease({ name: "Claims Slice v1.0", target_date: daysAgo(10).slice(0, 10), notes: "Denial Management GA" });
    itemsFor(["CLM-2", "CLM-3", "CLM-5"]).forEach((wi) => addReleaseItem(claims.id, wi.id));
    [["PHI de-id test green", true], ["Parity vs payer 835 (zero tolerance)", true], ["PHI access audit enabled", true], ["Runbook published", false]].forEach(([c, req]) => {
      const s = addStandard(claims.id, { criterion: c, required: req }); setStandardMet(s.id, { met: true, evidence: "signed 2026-06-26" });
    });
    updateRelease(claims.id, { scope_locked: true, status: "released" });

    // Clarity Slice v1.0 — in-flight: required de-id/parity standards unmet → gate NOT READY.
    const clarity = createRelease({ name: "Clarity Slice v1.0", target_date: daysAhead(21), notes: "LOS/Readmission + ED throughput" });
    [["PHI de-id test green", true], ["Readmission parity vs Clarity report", true], ["Freshness SLA met (fresh by 07:00)", false]].forEach(([c, req]) => addStandard(clarity.id, { criterion: c, required: req }));
    itemsFor(["EPC-2", "EPC-3", "EPC-4", "EPC-6"]).forEach((wi) => addReleaseItem(clarity.id, wi.id));
    updateRelease(clarity.id, { scope_locked: true });

    // FHIR Serving v1.0 — planned.
    const fhir = createRelease({ name: "FHIR Serving v1.0", target_date: daysAhead(45), notes: "SQL-on-FHIR + record match" });
    [["US Core R4 validation passed", true], ["SQL-on-FHIR ViewDefinition signed off", true]].forEach(([c, req]) => addStandard(fhir.id, { criterion: c, required: req }));
    itemsFor(["FHR-2", "FHR-3", "FHR-4", "FHR-6"]).forEach((wi) => addReleaseItem(fhir.id, wi.id));
  }

  // Engineering quality (Quality dashboard, Risk delivery signals) — healthcare-specific debt.
  if (listTechDebt().length === 0) {
    addTechDebt({ title: "Hardcoded CARC→reason crosswalk", area: "denial-mgmt", severity: "med", effort: "S", note: "Move to silver.ref_carc" });
    addTechDebt({ title: "MRN not tokenized in slv.encounter_hsp before de-id zone", area: "silver", severity: "high", effort: "M", note: "HIPAA direct-identifier leak" });
    addTechDebt({ title: "Non-zero money tolerance on fct_ar_aging balance", area: "claims", severity: "high", effort: "S", note: "Financial control totals MUST be zero tolerance" });
    addTechDebt({ title: "Missing lookback window on 835 watermark (late ERAs)", area: "claims", severity: "med", effort: "M" });
    addTechDebt({ title: "N+1 query in Clarity encounter conform", area: "epic-clarity", severity: "med", effort: "M" });
    addTechDebt({ title: "No ICD-10 code-validity DQ rule on slv.claim", area: "silver", severity: "low", effort: "M" });
    addTechDebt({ title: "PHI present in non-prod Clarity extract", area: "platform", severity: "high", effort: "M", note: "Non-prod MUST use de-identified/synthetic data" });
    const resolved = addTechDebt({ title: "Deprecated HL7 v2 parser library", area: "fhir-interop", severity: "low", effort: "S" });
    updateTechDebt(resolved.id, { status: "resolved" });
  }
  if (listCodeReviews().length === 0) {
    addCodeReview({ pr_ref: "PR-201", repo: "claims-etl", work_item_key: "CLM-3", verdict: "approved", findings: [], status: "closed" });
    addCodeReview({ pr_ref: "PR-208", repo: "claims-etl", work_item_key: "CLM-5", verdict: "changes_requested",
      findings: [{ file: "fct_claim_denial.sql", severity: "high", summary: "Money control total uses non-zero tolerance; must tie 835 BPR = Σ CLP" }], status: "open" });
    addCodeReview({ pr_ref: "PR-215", repo: "silver-conform", work_item_key: "EPC-3", verdict: "changes_requested",
      findings: [{ file: "slv_encounter_hsp.sql", severity: "high", summary: "MRN reaches de-id zone untokenized — direct identifier leak" }], status: "open" });
    addCodeReview({ pr_ref: "PR-221", repo: "fhir-serving", work_item_key: "FHR-3", verdict: "approved", findings: [], status: "closed" });
    addCodeReview({ pr_ref: "PR-230", repo: "credentialing", work_item_key: "CRD-5", verdict: "changes_requested",
      findings: [{ file: "sanction_match.sql", severity: "med", summary: "Match on name only; add NPI + DOB to cut false positives" }], status: "open" });
  }
  if (!getQualityMetrics()) setQualityMetrics({ coverage: 68, tests: 214, complexity: 7.4, duplication: 4.1, smells: 27, tech_debt_hours: 63 });

  // Sync-run history (Sync dashboard recent runs).
  if (listSyncRuns().length === 0) {
    for (const [source, added, changed] of [["jira", 33, 6], ["ado", 11, 3], ["jira", 0, 5]]) {
      const r = startSyncRun({ source, mode: "incremental" });
      finishSyncRun(r.id, { status: "ok", added, changed });
    }
  }

  if (listBackups().length === 0) { try { createBackup(); } catch { /* backups dir unavailable — skip */ } }
}

main();
