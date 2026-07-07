// GitHub connector: commits, PRs, branches, and PR creation, normalized to the shape repo.js emits.
// Grounded against docs.github.com/en/rest (api-version 2022-11-28).
// Two ways to point it at a repo, in priority order:
//   1. a connection object {owner, repo, token} passed per call (stored per-project — the "paste a link" flow)
//   2. a resolver set by repos.js (reads the stored connection for the active project)
//   3. env fallback: GITHUB_OWNER, GITHUB_REPO, GITHUB_TOKEN
// Read paths are gated by isConfigured(); write paths (createPullRequest) are human-approved at the route.

const API = "https://api.github.com";

// Injected by repos.js so governance/traceability (which call the repo adapter) pick up the
// per-project stored connection without the adapter importing the DB. Returns {owner,repo,token}|null.
let resolveConn = () => null;
export function setConnResolver(fn) { resolveConn = typeof fn === "function" ? fn : (() => null); }

function envConn() {
  const { GITHUB_OWNER: owner, GITHUB_REPO: repo, GITHUB_TOKEN: token } = process.env;
  return owner && repo && token ? { owner, repo, token } : null;
}

// Resolve the connection for a call: explicit arg → resolver (stored) → env. Token may come from env
// even when owner/repo are stored (so a link can be saved without persisting a secret).
function resolve(conn) {
  const c = conn || resolveConn() || {};
  const owner = c.owner ?? envConn()?.owner;
  const repo = c.repo ?? envConn()?.repo;
  const token = c.token || process.env.GITHUB_TOKEN;
  if (!owner || !repo || !token) throw new Error("github not configured: connect a repo link (owner/repo) and provide a token (stored or GITHUB_TOKEN)");
  return { owner, repo, token };
}

export function isConfigured(conn) {
  try { resolve(conn); return true; } catch { return false; }
}

// github.com/OWNER/REPO(.git)(/…) or git@github.com:OWNER/REPO.git → {owner, repo}
export function parseRepoUrl(url) {
  const s = String(url || "").trim();
  const m = s.match(/github\.com[/:]([^/]+)\/([^/#?]+?)(?:\.git)?(?:[/#?].*)?$/i);
  if (!m) throw new Error(`not a GitHub repo URL: ${url}`);
  return { owner: m[1], repo: m[2] };
}

async function ghFetch(path, { token }, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "vaxoora",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!res.ok) throw new Error(`github request failed: ${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json();
}

// ponytail: first page only (per_page=100). Add Link-header pagination when a repo overflows one page.
export async function pullCommits({ since, conn } = {}) {
  const c = resolve(conn);
  let path = `/repos/${c.owner}/${c.repo}/commits?per_page=100`;
  if (since) path += `&since=${encodeURIComponent(new Date(since).toISOString())}`;
  const data = await ghFetch(path, c);
  return (Array.isArray(data) ? data : []).map((x) => ({
    id: x.sha,
    title: (x.commit?.message || "").split("\n")[0],
    author: x.commit?.author?.name ?? x.author?.login ?? null,
    at: x.commit?.author?.date ?? null,
    external_ref: x.html_url,
  }));
}

export async function pullPullRequests({ conn } = {}) {
  const c = resolve(conn);
  const data = await ghFetch(`/repos/${c.owner}/${c.repo}/pulls?state=all&per_page=100`, c);
  return (Array.isArray(data) ? data : []).map((pr) => ({
    id: String(pr.number),
    title: pr.title,
    author: pr.user?.login ?? null,
    at: pr.created_at,
    external_ref: pr.html_url,
    status: pr.merged_at ? "merged" : pr.state ?? null,
    // ponytail: requested reviewers/teams = coverage signal (assigned, not approved). Approvals need /reviews.
    reviewers: (pr.requested_reviewers?.length ?? 0) + (pr.requested_teams?.length ?? 0),
    is_draft: !!pr.draft,
    target_branch: pr.base?.ref ?? null,
    source_branch: pr.head?.ref ?? null,
  }));
}

export async function listBranches({ conn } = {}) {
  const c = resolve(conn);
  const data = await ghFetch(`/repos/${c.owner}/${c.repo}/branches?per_page=100`, c);
  return (Array.isArray(data) ? data : []).map((b) => ({ name: b.name, protected: !!b.protected, sha: b.commit?.sha ?? null }));
}

// WRITE — human-approved at the route (requireRole manager). Opens a PR head→base.
export async function createPullRequest({ title, head, base = "main", body = "", conn } = {}) {
  const c = resolve(conn);
  if (!title || !head) throw new Error("createPullRequest requires title and head branch");
  const pr = await ghFetch(`/repos/${c.owner}/${c.repo}/pulls`, c, {
    method: "POST",
    body: JSON.stringify({ title, head, base, body }),
  });
  return { id: String(pr.number), title: pr.title, external_ref: pr.html_url, status: pr.state, target_branch: pr.base?.ref, source_branch: pr.head?.ref };
}

// Adapter-interface writes on the pull path stay always-human.
export async function postComment() { throw new Error("always-human: github postComment requires human approval"); }
export async function updateStatus() { throw new Error("always-human: github updateStatus requires human approval"); }
