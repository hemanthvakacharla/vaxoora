// E11c Plugin SDK (ADR-007 extension seam). Plugins in a directory register domain
// functions into the M7 orchestrator registry WITHOUT touching core.
//
// PLUGIN CONTRACT: a plugin is an ESM module that default-exports `register(api)`.
// It may call api.registerFunction({ id, kind, describe, run }) — same shape as
// orchestrator.register — and should return a manifest { name, version }.
// api also exposes api.appVersion.
//
// ERROR ISOLATION (not sandboxing): a broken plugin is caught, recorded with its
// error, and MUST NOT stop other plugins or crash boot.
//
// PluginEntry (returned by listPlugins/loadPlugins):
//   { file: string, name: string, version: string|null, functions: string[], error: string|null }
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { register as registerFunction, getFunctions } from "./orchestrator.js";

const LOADED = [];

export function listPlugins() { return LOADED.slice(); }

export async function loadPlugins(dir = join(process.cwd(), "plugins"), appVersion = "0") {
  LOADED.length = 0;
  if (!existsSync(dir)) return LOADED;
  const files = readdirSync(dir).filter(f => (f.endsWith(".js") || f.endsWith(".mjs")) && !f.startsWith("_"));
  for (const f of files.sort()) {
    const entry = { file: f, name: f, version: null, functions: [], error: null };
    try {
      const before = new Set(getFunctions().map(x => x.id));
      const mod = await import(pathToFileURL(join(dir, f)).href);
      const reg = mod.default;
      if (typeof reg !== "function") throw new Error("plugin must default-export a register(api) function");
      const api = { registerFunction, appVersion };
      const manifest = await reg(api) || {};
      entry.name = manifest.name || f;
      entry.version = manifest.version || null;
      entry.functions = getFunctions().map(x => x.id).filter(id => !before.has(id));
    } catch (e) { entry.error = String(e.message || e); }
    LOADED.push(entry);
  }
  return LOADED;
}
