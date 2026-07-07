// Repo module self-check: URL parse, per-project connect/status (token never leaked), commit/PR
// linkage to work items, branch list, and PR creation. No network — global.fetch stubbed.
// Temp DB via DB_PATH set BEFORE importing db (module init reads it). Run: node test-repos.js
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync } from "node:fs";

const tempDb = join(tmpdir(), `test-repos-${Date.now()}.db`);
process.env.DB_PATH = tempDb;
delete process.env.GITHUB_TOKEN; // force stored-token path

const github = await import("./src/adapters/github.js");
const db = await import("./src/db.js");
const repos = await import("./src/repos.js");

try {
  // --- URL parsing ---
  assert.deepEqual(github.parseRepoUrl("https://github.com/acme/app"), { owner: "acme", repo: "app" });
  assert.deepEqual(github.parseRepoUrl("https://github.com/acme/app.git"), { owner: "acme", repo: "app" });
  assert.deepEqual(github.parseRepoUrl("git@github.com:acme/app.git"), { owner: "acme", repo: "app" });
  assert.deepEqual(github.parseRepoUrl("https://github.com/acme/app/pull/7"), { owner: "acme", repo: "app" });
  assert.throws(() => github.parseRepoUrl("https://gitlab.com/x/y"), /not a GitHub repo URL/);

  // --- not connected yet ---
  assert.equal(repos.status().connected, false, "no connection initially");

  // --- connect stores owner/repo, never leaks token ---
  const pub = repos.connect({ repo_url: "https://github.com/acme/app", token: "ghp_secret" });
  assert.equal(pub.owner, "acme"); assert.equal(pub.repo, "app");
  assert.equal(pub.has_token, true);
  assert.equal(JSON.stringify(pub).includes("ghp_secret"), false, "token must not appear in public connection");
  const st = repos.status();
  assert.equal(st.connected, true); assert.equal(st.configured, true);
  assert.equal(JSON.stringify(st).includes("ghp_secret"), false, "status must not leak token");

  // --- seed a work item so commit/PR linkage has a known key ---
  db.upsertWorkItem({ source: "test", external_key: "LOY-1", type: "story", title: "Enrol", description: "x", status: "active" });

  // --- stub fetch: capture request, branch on path ---
  let lastUrl = "", lastInit = null;
  global.fetch = async (url, init = {}) => {
    lastUrl = url; lastInit = init;
    const u = String(url);
    let body;
    if (u.includes("/commits")) body = [{ sha: "deadbeef", html_url: "https://gh/c", commit: { message: "feat: LOY-1 enrol\n\nx", author: { name: "Ada", date: "2026-01-02T00:00:00Z" } } }];
    else if (u.includes("/pulls") && init.method === "POST") body = { number: 9, title: JSON.parse(init.body).title, html_url: "https://gh/p/9", state: "open", base: { ref: "main" }, head: { ref: "feature/loy-1" } };
    else if (u.includes("/pulls")) body = [{ number: 7, title: "Fix LOY-1", html_url: "https://gh/p/7", created_at: "2026-01-03T00:00:00Z", state: "open", draft: false, user: { login: "g" }, requested_reviewers: [{}], base: { ref: "main" }, head: { ref: "fix" }, merged_at: null }];
    else if (u.includes("/branches")) body = [{ name: "main", protected: true, commit: { sha: "a" } }, { name: "dev", protected: false, commit: { sha: "b" } }];
    return { ok: true, status: 200, json: async () => body };
  };

  // --- commits carry the connection + linkage ---
  const commits = await repos.commits({});
  assert.ok(lastUrl.startsWith("https://api.github.com/repos/acme/app/commits"), "uses stored owner/repo");
  assert.equal(lastInit.headers.Authorization, "Bearer ghp_secret", "stored token used");
  assert.deepEqual(commits[0].linked_keys, ["LOY-1"], "commit linked to work item");

  // --- PRs list + linkage + merged/state ---
  const prs = await repos.pulls();
  assert.equal(prs[0].id, "7"); assert.deepEqual(prs[0].linked_keys, ["LOY-1"]);
  assert.equal(prs[0].source_branch, "fix");

  // --- branches ---
  const br = await repos.branches();
  assert.deepEqual(br.map((b) => b.name), ["main", "dev"]);
  assert.equal(br[0].protected, true);

  // --- create PR (write) ---
  const created = await repos.createPR({ title: "Add enrol", head: "feature/loy-1", base: "main", body: "closes LOY-1" });
  assert.equal(lastInit.method, "POST");
  assert.equal(created.id, "9"); assert.equal(created.source_branch, "feature/loy-1");

  // --- governance path sees the stored connection via the injected resolver ---
  assert.equal(github.isConfigured(), true, "resolver makes github.isConfigured() true for the active project");

  // --- disconnect ---
  assert.equal(repos.disconnect(), true);
  assert.equal(repos.status().connected, false);

  console.log("test-repos: OK");
} finally {
  for (const f of [tempDb, tempDb + "-wal", tempDb + "-shm"]) if (existsSync(f)) unlinkSync(f);
}
