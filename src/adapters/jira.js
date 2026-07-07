// Jira Cloud adapter (ADR-002). REST v3, JQL search, Basic auth (email:api_token).
// Grounded against https://developer.atlassian.com/cloud/jira/platform/rest/v3/ this session for
// the documented shape of POST /rest/api/3/search (jql/fields/maxResults/startAt -> issues[]).
// The comments endpoint fetch didn't resolve from that doc site (JS-rendered); it uses the
// well-known stable GET /rest/api/3/issue/{key}/comment shape instead — flagged below.

// Story points and sprint both live on Jira custom fields whose ID varies per site — no fixed ID
// is documented. Override via env if this deployment's field differs from the common default.
const STORY_POINTS_FIELD = process.env.JIRA_STORY_POINTS_FIELD || "customfield_10016";
const SPRINT_FIELD = process.env.JIRA_SPRINT_FIELD || "customfield_10020";

function requireEnv() {
  const { JIRA_BASE_URL: url, JIRA_EMAIL: email, JIRA_API_TOKEN: token } = process.env;
  if (!url || !email || !token) throw new Error("jira not configured: set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN");
  return { base: url.replace(/\/$/, ""), auth: "Basic " + Buffer.from(`${email}:${token}`).toString("base64") };
}

async function jiraFetch(path, opts = {}) {
  const { base, auth } = requireEnv();
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`jira request failed: ${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json();
}

// ADF (Atlassian Document Format) -> plain text. Jira v3 returns descriptions/comment bodies as
// ADF, not strings — flatten just enough for a WorkItem.description field.
function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.text) return node.text;
  if (Array.isArray(node.content)) return node.content.map(adfToText).join(node.type === "paragraph" ? "\n" : "");
  return "";
}

function mapIssue(issue) {
  const f = issue.fields || {};
  const sprintField = f[SPRINT_FIELD];
  const sprint = Array.isArray(sprintField) ? sprintField[sprintField.length - 1]?.name ?? null : sprintField?.name ?? null;
  return {
    source: "jira",
    external_key: issue.key,
    type: (f.issuetype?.name || "story").toLowerCase(),
    title: f.summary ?? null,
    description: adfToText(f.description),
    status: f.status?.name ?? null,
    sprint,
    assignee: f.assignee?.displayName ?? null,
    story_points: f[STORY_POINTS_FIELD] ?? null,
    parent_id: f.parent?.key ?? null,
    labels: f.labels ?? [],
    updated_at: f.updated ?? null,
    raw: issue,
  };
}

export async function pullWorkItems({ since } = {}) {
  requireEnv();
  const jql = since ? `updated >= "${new Date(since).toISOString().slice(0, 16).replace("T", " ")}" ORDER BY updated ASC` : "ORDER BY updated ASC";
  const fields = ["summary", "description", "status", "issuetype", "assignee", "parent", "labels", "updated", STORY_POINTS_FIELD, SPRINT_FIELD];
  const items = [];
  let startAt = 0;
  for (;;) {
    // POST /rest/api/3/search: grounded shape (jql, fields, maxResults, startAt) -> { issues, total }.
    const data = await jiraFetch("/rest/api/3/search", { method: "POST", body: JSON.stringify({ jql, fields, maxResults: 100, startAt }) });
    const issues = data.issues || [];
    items.push(...issues.map(mapIssue));
    startAt += issues.length;
    if (!issues.length || startAt >= (data.total ?? startAt)) break;
  }
  return items;
}

export async function pullComments({ since } = {}) {
  const items = await pullWorkItems({ since });
  const out = [];
  for (const wi of items) {
    // GET /rest/api/3/issue/{key}/comment — well-known stable endpoint. VERIFY against live API:
    // this session's doc fetch for the comments group didn't resolve, so the response shape below
    // (comments[].{id,author,body,created}) is the documented common case, not re-confirmed here.
    const data = await jiraFetch(`/rest/api/3/issue/${encodeURIComponent(wi.external_key)}/comment`);
    for (const c of data.comments || []) {
      out.push({ source: "jira", work_item_key: wi.external_key, thread_id: c.id, author: c.author?.displayName ?? null, body: adfToText(c.body), at: c.created, status: "open" });
    }
  }
  return out;
}

export async function postComment() { throw new Error("always-human: jira postComment requires human approval"); }
export async function updateStatus() { throw new Error("always-human: jira updateStatus requires human approval"); }

// Not part of the adapter interface — used by GET /connectors to report configured status without secrets.
export function isConfigured() { return !!(process.env.JIRA_BASE_URL && process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN); }
