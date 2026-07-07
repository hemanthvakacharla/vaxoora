// Phase M10 (E11c) self-check: plugin SDK — directory load, error isolation, orchestrator registration.
// No API calls. Temp DB via DB_PATH — set BEFORE importing db (module-level init reads it).
import assert from "node:assert";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, unlinkSync, mkdtempSync, writeFileSync, rmdirSync } from "node:fs";

const tempDb = join(tmpdir(), `test-phase-m10-${Date.now()}.db`);
process.env.DB_PATH = tempDb;

// Dynamic import, not static: static imports are hoisted and would evaluate db.js (reading
// DB_PATH) before the assignment above ever runs, silently falling back to the shared default db.
await import("./src/db.js");
const orch = await import("./src/orchestrator.js");
const plugins = await import("./src/plugins.js");

const tmpDir = mkdtempSync(join(tmpdir(), "m10-plugins-"));
const goodFile = join(tmpDir, "good.js");
const brokenFile = join(tmpDir, "broken.js");

try {
  writeFileSync(goodFile, `export default function register(api){
  api.registerFunction({ id:"tst_probe", kind:"test", describe:"x", run:async()=>({value:1,evidence:"one"}) });
  return { name:"good", version:"9.9" };
}
`);
  writeFileSync(brokenFile, `export default function register(){ throw new Error("boom"); }
`);

  const loaded = await plugins.loadPlugins(tmpDir, "1.0.0");
  assert.equal(loaded.length, 2, "both plugin files loaded");

  const good = loaded.find(p => p.file === "good.js");
  assert.ok(good.name === "good" && good.version === "9.9" && good.functions.includes("tst_probe") && good.error === null,
    "good plugin: manifest read, function registered, no error");

  const broken = loaded.find(p => p.file === "broken.js");
  assert.ok(broken.error && /boom/.test(broken.error), "broken plugin isolated, error recorded, did not throw");

  assert.ok(orch.getFunctions().some(f => f.id === "tst_probe"), "plugin fn registered into orchestrator registry");

  const r = await orch.orchestrate({ tasks: ["tst_probe"] });
  assert.ok(r.accepted === 1 && r.artifacts[0].validated === true, "plugin fn runs through the validated pipeline");

  assert.ok(Array.isArray(plugins.listPlugins()) && plugins.listPlugins().length === 2, "listPlugins reflects last load");

  console.log("ok — E11c: plugin SDK — directory load, error isolation, orchestrator registration");
} finally {
  for (const f of [goodFile, brokenFile]) if (existsSync(f)) unlinkSync(f);
  if (existsSync(tmpDir)) rmdirSync(tmpDir);
  for (const f of [tempDb, `${tempDb}-wal`, `${tempDb}-shm`]) if (existsSync(f)) unlinkSync(f);
}
