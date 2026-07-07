// Azure DevOps Boards adapter (ADR-002). WIQL query -> batch work-item get. Basic auth (':'+PAT).
// Grounded this session against learn.microsoft.com/en-us/rest/api/azure/devops/wit/{wiql,work-items}:
// POST .../_apis/wit/wiql (body {query}) -> {workItems:[{id,url}]}, and
// POST .../_apis/wit/workitemsbatch (body {ids,fields}) -> {value:[{id,fields}]}.
// The work-item comments endpoint (preview) wasn't fetched this session — flagged below.
const FIELDS = ["System.Title", "System.State", "System.WorkItemType", "System.Description", "Microsoft.VSTS.Scheduling.StoryPoints", "System.IterationPath", "System.AssignedTo", "System.Tags", "System.ChangedDate"];

function requireEnv() {
  const { ADO_ORG: org, ADO_PROJECT: project, ADO_PAT: pat } = process.env;
  if (!org || !project || !pat) throw new Error("ado not configured: set ADO_ORG, ADO_PROJECT, ADO_PAT");
  return { org, project, auth: "Basic " + Buffer.from(`:${pat}`).toString("base64") };
}

async function adoFetch(org, path, opts = {}) {
  const { auth } = requireEnv();
  const res = await fetch(`https://dev.azure.com/${org}${path}`, {
    ...opts,
    headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`ado request failed: ${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json();
}

function mapWorkItem(wi) {
  const f = wi.fields || {};
  return {
    source: "ado",
    external_key: String(wi.id),
    type: (f["System.WorkItemType"] || "").toLowerCase(),
    title: f["System.Title"] ?? null,
    description: f["System.Description"] ?? null,
    status: f["System.State"] ?? null,
    sprint: f["System.IterationPath"] ?? null,
    assignee: f["System.AssignedTo"]?.displayName ?? null,
    story_points: f["Microsoft.VSTS.Scheduling.StoryPoints"] ?? null,
    parent_id: null, // parent linkage needs $expand=Relations parsing — add when the ADO epic rollup is needed
    labels: String(f["System.Tags"] || "").split(";").map((s) => s.trim()).filter(Boolean),
    updated_at: f["System.ChangedDate"] ?? null,
    raw: wi,
  };
}

export async function pullWorkItems({ since } = {}) {
  const { org, project } = requireEnv();
  const dateFilter = since ? ` AND [System.ChangedDate] >= '${new Date(since).toISOString().slice(0, 10)}'` : "";
  const wiql = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${project}'${dateFilter} ORDER BY [System.ChangedDate] DESC`;
  const queryPath = `/${encodeURIComponent(project)}/_apis/wit/wiql?api-version=7.1`;
  const result = await adoFetch(org, queryPath, { method: "POST", body: JSON.stringify({ query: wiql }) });
  const ids = (result.workItems || []).map((w) => w.id);
  if (!ids.length) return [];

  const items = [];
  const batchPath = `/${encodeURIComponent(project)}/_apis/wit/workitemsbatch?api-version=7.1`;
  for (let i = 0; i < ids.length; i += 200) { // documented max 200 per batch
    const batch = await adoFetch(org, batchPath, { method: "POST", body: JSON.stringify({ ids: ids.slice(i, i + 200), fields: FIELDS }) });
    items.push(...(batch.value || []).map(mapWorkItem));
  }
  return items;
}

export async function pullComments({ since } = {}) {
  const { org, project } = requireEnv();
  const items = await pullWorkItems({ since });
  const out = [];
  for (const wi of items) {
    // GET .../_apis/wit/workItems/{id}/comments?api-version=7.1-preview.3 — VERIFY against live API:
    // this is a preview API and wasn't fetched from docs this session; shape below is the documented
    // common case (comments[].{id,text,createdBy,createdDate}), not re-confirmed here.
    const data = await adoFetch(org, `/${encodeURIComponent(project)}/_apis/wit/workItems/${wi.external_key}/comments?api-version=7.1-preview.3`);
    for (const c of data.comments || []) {
      out.push({ source: "ado", work_item_key: wi.external_key, thread_id: c.id, author: c.createdBy?.displayName ?? null, body: c.text, at: c.createdDate, status: "open" });
    }
  }
  return out;
}

export async function postComment() { throw new Error("always-human: ado postComment requires human approval"); }
export async function updateStatus() { throw new Error("always-human: ado updateStatus requires human approval"); }

// Not part of the adapter interface — used by GET /connectors to report configured status without secrets.
export function isConfigured() { return !!(process.env.ADO_ORG && process.env.ADO_PROJECT && process.env.ADO_PAT); }
