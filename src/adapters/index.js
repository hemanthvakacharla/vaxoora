// Integration layer (ADR-002): one interface, adapters registered here, so features never branch
// on source.
//
// Adapter interface (each adapter module exports these):
//   pullWorkItems({ since, path? }) -> Promise<WorkItem[]>   // WorkItem shape: docs/data-model.md
//   pullComments({ since })         -> Promise<Comment[]>    // Comment shape: docs/data-model.md
//   postComment(workItemKey, body)  -> Promise<void>         // always-human, gated (architecture.md)
//   updateStatus(workItemKey, status) -> Promise<void>       // always-human, gated
//
// excel is read-only: postComment/updateStatus throw 'always-human: excel is read-only'.
// jira/ado hit their live REST APIs (env-configured, ADR-002); repo is ADO Git (or local `git log`).
import * as excel from "./excel.js";
import * as jira from "./jira.js";
import * as ado from "./ado.js";
import * as repo from "./repo.js";

const ADAPTERS = { excel, jira, ado, repo };

export function getAdapter(source) {
  const adapter = ADAPTERS[source];
  if (!adapter) throw new Error(`unknown adapter source: ${source}`);
  return adapter;
}

// GET /connectors: booleans only, no secrets — each adapter's own isConfigured() reads its env vars.
export function listConnectors() {
  return [
    { source: "jira", configured: jira.isConfigured(), kind: "work_items" },
    { source: "ado", configured: ado.isConfigured(), kind: "work_items" },
    { source: "repo", configured: repo.isConfigured(), kind: "repo", provider: repo.repoProvider() },
  ];
}
