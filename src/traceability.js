// Traceability engine (M1 / F-E4.1..4.2). Deterministic, computed on read — the source
// systems are the system of record, so lineage is derived, not stored (docs/data-model.md:
// "Lineage gaps ... computed on read"). Persisting verified edges via db.addLineageEdge() is
// available if an immutable audit snapshot is ever required.
// ponytail: compute-on-read; add stored edges only if audit needs immutable history.
import { listWorkItems, listReleases, getRelease } from "./db.js";
import { getAdapter } from "./adapters/index.js";

const isFeature = (t) => /epic|feature/i.test(t || "");
const up = (s) => String(s ?? "").toUpperCase();

// Keys a commit/PR references — but ONLY tokens that match a real work item, so we never
// fabricate a link. Supports Jira-style ABC-123 and ADO-style AB#123 / #123.
export function extractKeys(text, knownKeys) {
  const out = new Set();
  const s = String(text || "");
  for (const m of s.matchAll(/\b([A-Za-z][A-Za-z0-9]+-\d+)\b/g)) if (knownKeys.has(up(m[1]))) out.add(up(m[1]));
  for (const m of s.matchAll(/(?:AB)?#(\d+)\b/g)) if (knownKeys.has(m[1])) out.add(m[1]);
  return [...out];
}

async function pullRepo(fn) {
  try { return { rows: await getAdapter("repo")[fn]({}), ok: true }; }
  catch (e) { return { rows: [], ok: false, error: String(e.message || e) }; }
}

// Full traceability graph + broken-link gaps for the active project.
export async function buildTraceability() {
  const items = listWorkItems();
  const byKey = new Map(), byId = new Map(), knownKeys = new Set();
  for (const wi of items) { byKey.set(up(wi.external_key), wi); byId.set(wi.id, wi); knownKeys.add(up(wi.external_key)); knownKeys.add(String(wi.external_key)); }
  // parent_id holds either the parent's external key (adapters) or internal id
  const parentOf = (wi) => byKey.get(up(wi.parent_id)) || byId.get(wi.parent_id) || null;

  const releases = listReleases().map((r) => getRelease(r.id));
  const releasedIds = new Set();
  for (const rel of releases) for (const it of rel.items) releasedIds.add(it.work_item_id);

  const commitsR = await pullRepo("pullCommits");
  const prsR = await pullRepo("pullPullRequests");
  const withKeys = (rows) => rows.map((r) => ({ ...r, keys: extractKeys(r.title, knownKeys) }));
  const commits = withKeys(commitsR.rows), prs = withKeys(prsR.rows);
  const refs = (wi, list) => list.filter((x) => x.keys.includes(up(wi.external_key)) || x.keys.includes(String(wi.external_key)));

  // per-release chain: release → feature → story → commits/PRs
  const chains = releases.map((rel) => {
    const stories = rel.items.map((it) => byId.get(it.work_item_id)).filter(Boolean);
    const feats = new Map();
    for (const s of stories) {
      const f = parentOf(s), fk = f ? f.id : "(no feature)";
      if (!feats.has(fk)) feats.set(fk, { feature: f && { key: f.external_key, title: f.title }, stories: [] });
      feats.get(fk).stories.push({
        key: s.external_key, title: s.title, status: s.status,
        commits: refs(s, commits).map((c) => ({ id: String(c.id).slice(0, 10), title: c.title })),
        prs: refs(s, prs).map((p) => ({ id: p.id, title: p.title })),
        broken: !f, // story with no parent feature = broken chain
      });
    }
    return { release: { id: rel.id, name: rel.name, target_date: rel.target_date }, features: [...feats.values()] };
  });

  // gaps
  const stories = items.filter((w) => !isFeature(w.type));
  const unlinked_stories = stories.filter((s) => {
    const parent = parentOf(s);
    return !releasedIds.has(s.id) && !(parent && releasedIds.has(parent.id));
  }).map((s) => ({ key: s.external_key, title: s.title, reason: "no story→feature→release path" }));
  const orphan_commits = commitsR.ok ? commits.filter((c) => !c.keys.length).map((c) => ({ id: String(c.id).slice(0, 10), title: c.title, reason: "no work-item reference" })) : [];
  const unlinked_prs = prsR.ok ? prs.filter((p) => !p.keys.length).map((p) => ({ id: p.id, title: p.title, reason: "no story link" })) : [];

  const notes = [];
  if (!commitsR.ok) notes.push("commit→story tracing needs a repo connector (ADO Git or GIT_REPO_PATH)");
  if (!prsR.ok) notes.push("PR→story tracing needs an ADO Git connector");

  return {
    chains,
    gaps: { unlinked_stories, orphan_commits, unlinked_prs },
    summary: { releases: releases.length, stories: stories.length, commits: commits.length, prs: prs.length,
      broken_links: unlinked_stories.length + orphan_commits.length + unlinked_prs.length },
    notes,
  };
}
