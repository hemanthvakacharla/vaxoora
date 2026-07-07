// Deterministic scope/creep metrics. No LLM calls here (docs/model-routing.md: reports use Opus 4.8, but the numbers themselves are pure math).
import { listBaseline, listRegisterRows, listWorkItems, listWorkItemSnapshots } from "./db.js";

const SIZE_WEIGHT = { S: 1, M: 3, L: 8 };

export function listScopeDeltas() {
  return listRegisterRows("scope").map((r) => ({
    id: r.id,
    ask: r.data?.ask,
    classification: r.data?.classification,
    size: r.data?.size,
    note: r.data?.note,
    confidence: r.confidence,
    source: r.source,
    at: r.at,
  }));
}

export function listGrownWorkItems() {
  return listWorkItems()
    .map((wi) => {
      const snaps = listWorkItemSnapshots(wi.id);
      const distinct = new Set(snaps.map((s) => s.description_hash));
      return { ...wi, snapshot_count: snaps.length, distinct_hashes: distinct.size };
    })
    .filter((wi) => wi.distinct_hashes > 1);
}

export function computeCreep() {
  const baseline_count = listBaseline().length;
  const deltas = listScopeDeltas();
  const out_count = deltas.filter((d) => d.classification === "out").length;
  const gray_count = deltas.filter((d) => d.classification === "gray").length;
  const grown_count = listGrownWorkItems().length;
  const ask_weight = deltas
    .filter((d) => d.classification === "out" || d.classification === "gray")
    .reduce((sum, d) => sum + (SIZE_WEIGHT[d.size] || 0), 0);
  const creep_pct = ((out_count + gray_count) / Math.max(1, baseline_count)) * 100;
  const creep_weighted_pct = (ask_weight / Math.max(1, baseline_count)) * 100;
  return { baseline_count, out_count, gray_count, grown_count, ask_weight, creep_pct, creep_weighted_pct };
}
