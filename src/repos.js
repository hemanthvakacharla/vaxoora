// Repo module — a GitHub-link wrapper that behaves like Azure Repos inside Vaxoora: connect a repo
// by pasting its URL (per project), then browse commits / PRs / branches and open PRs, with every
// commit and PR linked to the work items it references. Read-only except createPR (human-approved).
import * as github from "./adapters/github.js";
import { getRepoConnection, setRepoConnection, removeRepoConnection, listWorkItems } from "./db.js";
import { extractKeys } from "./traceability.js";

// Tell the github adapter how to find the active project's stored connection, so the repo adapter
// (used by git governance + traceability) transparently uses the pasted link — no DB import there.
github.setConnResolver(() => {
  const c = getRepoConnection();
  return c ? { owner: c.owner, repo: c.repo, token: c.token || process.env.GITHUB_TOKEN } : null;
});

function conn() {
  const c = getRepoConnection();
  if (!c) return null;
  return { owner: c.owner, repo: c.repo, token: c.token || process.env.GITHUB_TOKEN };
}

export function connect({ repo_url, token }) {
  const { owner, repo } = github.parseRepoUrl(repo_url); // throws on a non-GitHub URL
  return publicConn(setRepoConnection({ provider: "github", repo_url, owner, repo, token }));
}
export function disconnect() { return removeRepoConnection(); }

// Never leak the token to a response.
function publicConn(c) {
  if (!c) return null;
  return { provider: c.provider, repo_url: c.repo_url, owner: c.owner, repo: c.repo, connected_at: c.connected_at, has_token: !!c.token, uses_env_token: !c.token && !!process.env.GITHUB_TOKEN };
}

export function status() {
  const c = getRepoConnection();
  return { connected: !!c, configured: github.isConfigured(conn() || undefined), connection: publicConn(c) };
}

const knownKeys = () => {
  const s = new Set();
  for (const w of listWorkItems()) { if (w.external_key) { s.add(String(w.external_key)); s.add(String(w.external_key).toUpperCase()); } }
  return s;
};
const withLinks = (rows) => { const keys = knownKeys(); return rows.map((r) => ({ ...r, linked_keys: extractKeys(r.title, keys) })); };

export async function commits({ since } = {}) { return withLinks(await github.pullCommits({ since, conn: conn() || undefined })); }
export async function pulls() { return withLinks(await github.pullPullRequests({ conn: conn() || undefined })); }
export async function branches() { return github.listBranches({ conn: conn() || undefined }); }
export async function createPR({ title, head, base, body }) { return github.createPullRequest({ title, head, base, body, conn: conn() || undefined }); }
