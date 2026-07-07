// Repo connector: Azure DevOps Git commits/PRs, or a local git checkout via `git log`.
// Grounded this session against learn.microsoft.com/en-us/rest/api/azure/devops/git/{commits,pull-requests}:
// GET .../_apis/git/repositories/{repo}/commits (searchCriteria.fromDate) -> {value:[{commitId,author,comment,remoteUrl}]}
// GET .../_apis/git/repositories/{repo}/pullrequests -> {value:[{pullRequestId,title,createdBy,creationDate,url}]}
import { execFileSync } from "node:child_process";
import * as github from "./github.js";

function hasAdoRepoConfig() {
  return !!(process.env.ADO_ORG && process.env.ADO_PROJECT && process.env.ADO_REPO && process.env.ADO_PAT);
}

function requireAdoRepoEnv() {
  const { ADO_ORG: org, ADO_PROJECT: project, ADO_REPO: repo, ADO_PAT: pat } = process.env;
  if (!org || !project || !repo || !pat) throw new Error("ado repo not configured: set ADO_ORG, ADO_PROJECT, ADO_REPO, ADO_PAT");
  return { org, project, repo, auth: "Basic " + Buffer.from(`:${pat}`).toString("base64") };
}

async function adoRepoFetch(path) {
  const { org, auth } = requireAdoRepoEnv();
  const res = await fetch(`https://dev.azure.com/${org}${path}`, { headers: { Authorization: auth, Accept: "application/json" } });
  if (!res.ok) throw new Error(`ado git request failed: ${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  return res.json();
}

async function pullAdoCommits({ since } = {}) {
  const { project, repo } = requireAdoRepoEnv();
  let path = `/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo)}/commits?api-version=7.1`;
  if (since) path += `&searchCriteria.fromDate=${encodeURIComponent(new Date(since).toISOString())}`;
  const data = await adoRepoFetch(path);
  return (data.value || []).map((c) => ({ id: c.commitId, title: (c.comment || "").split("\n")[0], author: c.author?.name ?? null, at: c.author?.date ?? null, external_ref: c.remoteUrl || c.url }));
}

async function pullAdoPullRequests() {
  const { project, repo } = requireAdoRepoEnv();
  const data = await adoRepoFetch(`/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo)}/pullrequests?api-version=7.1&searchCriteria.status=all`);
  return (data.value || []).map((pr) => ({ id: String(pr.pullRequestId), title: pr.title, author: pr.createdBy?.displayName ?? null, at: pr.creationDate, external_ref: pr.url, status: pr.status ?? null, reviewers: Array.isArray(pr.reviewers) ? pr.reviewers.length : 0, is_draft: !!pr.isDraft, target_branch: pr.targetRefName ?? null }));
}

// ponytail: shells out to the system `git` binary rather than a git-log-parsing library — `git log`
// with a field separator is the whole job, no dependency earns its keep here.
function pullLocalGitCommits({ since } = {}) {
  const repoPath = process.env.GIT_REPO_PATH;
  const args = ["-C", repoPath, "log", "--pretty=format:%H%x1f%s%x1f%an%x1f%aI"];
  if (since) args.push(`--since=${since}`);
  let out;
  try {
    out = execFileSync("git", args, { encoding: "utf8" });
  } catch (e) {
    throw new Error(`git log failed for GIT_REPO_PATH=${repoPath}: ${e.message}`);
  }
  return out.split("\n").filter(Boolean).map((line) => {
    const [id, title, author, at] = line.split("\x1f");
    return { id, title, author, at, external_ref: `${repoPath}#${id}` };
  });
}

export async function pullCommits({ since } = {}) {
  if (github.isConfigured()) return github.pullCommits({ since });
  if (hasAdoRepoConfig()) return pullAdoCommits({ since });
  if (process.env.GIT_REPO_PATH) return pullLocalGitCommits({ since });
  throw new Error("repo not configured: set GITHUB_OWNER/GITHUB_REPO/GITHUB_TOKEN, ADO_ORG/ADO_PROJECT/ADO_REPO/ADO_PAT, or GIT_REPO_PATH");
}

export async function pullPullRequests() {
  if (github.isConfigured()) return github.pullPullRequests();
  if (hasAdoRepoConfig()) return pullAdoPullRequests();
  throw new Error("repo not configured: set GITHUB_OWNER/GITHUB_REPO/GITHUB_TOKEN or ADO_ORG/ADO_PROJECT/ADO_REPO/ADO_PAT (local git has no pull-request concept)");
}

export async function postComment() { throw new Error("always-human: repo postComment requires human approval"); }
export async function updateStatus() { throw new Error("always-human: repo updateStatus requires human approval"); }

// Not part of the adapter interface — used by GET /connectors to report configured status without secrets.
export function isConfigured() { return github.isConfigured() || hasAdoRepoConfig() || !!process.env.GIT_REPO_PATH; }

// Which backend the repo seam is using — surfaced by GET /connectors so the UI can show "GitHub".
export function repoProvider() {
  if (github.isConfigured()) return "github";
  if (hasAdoRepoConfig()) return "ado";
  if (process.env.GIT_REPO_PATH) return "local-git";
  return null;
}
