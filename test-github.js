// GitHub adapter self-check: env-gating, header contract, and normalization of commits/PRs to the
// shape gitGovernance expects (commitStats/prStats read .title/.id/.reviewers/.is_draft). No network:
// global.fetch is stubbed. Run: node test-github.js
import assert from "node:assert";

const github = await import("./src/adapters/github.js");

// --- isConfigured gating ---
delete process.env.GITHUB_OWNER; delete process.env.GITHUB_REPO; delete process.env.GITHUB_TOKEN;
assert.equal(github.isConfigured(), false, "unconfigured => false");
process.env.GITHUB_OWNER = "acme"; process.env.GITHUB_REPO = "app"; process.env.GITHUB_TOKEN = "t";
assert.equal(github.isConfigured(), true, "all three set => true");

// --- fetch stub: capture the request, return canned GitHub payloads ---
let lastUrl = "", lastHeaders = {};
const commitsPayload = [{ sha: "abc123", html_url: "https://gh/c/abc", commit: { message: "feat: add LOY-1 enrol\n\nbody", author: { name: "Ada", date: "2026-01-02T00:00:00Z" } } }];
const pullsPayload = [{ number: 7, title: "Fix LOY-2", html_url: "https://gh/p/7", created_at: "2026-01-03T00:00:00Z", state: "open", draft: true, user: { login: "grace" }, requested_reviewers: [{ login: "a" }, { login: "b" }], requested_teams: [{ slug: "core" }], base: { ref: "main" } }];
global.fetch = async (url, opts) => {
  lastUrl = url; lastHeaders = opts.headers;
  const body = url.includes("/pulls") ? pullsPayload : commitsPayload;
  return { ok: true, json: async () => body };
};

// --- commits normalize + header contract ---
const commits = await github.pullCommits({ since: "2026-01-01" });
assert.ok(lastUrl.startsWith("https://api.github.com/repos/acme/app/commits"), "commits path");
assert.ok(lastUrl.includes("since=2026-01-01"), "since passed through");
assert.equal(lastHeaders.Authorization, "Bearer t", "bearer auth");
assert.ok(lastHeaders["User-Agent"], "User-Agent required by GitHub");
assert.deepEqual(commits[0], { id: "abc123", title: "feat: add LOY-1 enrol", author: "Ada", at: "2026-01-02T00:00:00Z", external_ref: "https://gh/c/abc" }, "commit normalized (first line only)");

// --- PRs normalize (reviewers = requested reviewers + teams; is_draft; status) ---
const prs = await github.pullPullRequests();
assert.ok(lastUrl.includes("/pulls?state=all"), "pulls state=all");
assert.equal(prs[0].id, "7");
assert.equal(prs[0].reviewers, 3, "2 reviewers + 1 team");
assert.equal(prs[0].is_draft, true);
assert.equal(prs[0].status, "open");
assert.equal(prs[0].target_branch, "main");

// --- non-ok surfaces the status ---
global.fetch = async () => ({ ok: false, status: 404, statusText: "Not Found", text: async () => "nope" });
await assert.rejects(() => github.pullCommits({}), /github request failed: 404/, "http error surfaced");

// --- writes are always-human ---
await assert.rejects(() => github.postComment(), /always-human/);

console.log("test-github: OK");
