// One LLM seam for every provider. Call sites pass a resolved model id; the provider is inferred
// from it. Claude → Anthropic SDK (json_schema output, prompt caching). ChatGPT + DeepSeek →
// OpenAI-compatible /chat/completions over fetch (no SDK needed; DeepSeek IS OpenAI-shaped).
// Provider selection is a runtime setting (getProvider/setProvider), persisted by server.js in
// app_state. No top-level DB import here — keeps this module cheap to load in tests.
import { modelFor, modelForTier } from "./modelRouter.js";

export const PROVIDERS = ["anthropic", "openai", "deepseek"];
export const PROVIDER_LABELS = { anthropic: "Claude", openai: "ChatGPT (OpenAI)", deepseek: "DeepSeek" };

// OpenAI-compatible endpoints. base is joined with /chat/completions.
const OPENAI_COMPAT = {
  openai: { base: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY" },
  deepseek: { base: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1", keyEnv: "DEEPSEEK_API_KEY" },
};

let _provider = PROVIDERS.includes(process.env.LLM_PROVIDER) ? process.env.LLM_PROVIDER : "anthropic";
export const getProvider = () => _provider;
export function setProvider(p) {
  if (!PROVIDERS.includes(p)) throw new Error(`unknown LLM provider: ${p} (expected ${PROVIDERS.join(", ")})`);
  _provider = p;
  return p;
}

// Provider→model resolution against the active provider (call sites stay task-oriented).
export const modelForTask = (task) => modelFor(task, _provider);
export const modelForTierActive = (tier) => modelForTier(tier, _provider);

// Infer provider from a model id (so a call site can pass any resolved model).
export function providerOf(model) {
  const m = String(model || "");
  if (m.startsWith("deepseek")) return "deepseek";
  if (/^(gpt-|o1|o3|o4|chatgpt)/i.test(m)) return "openai";
  return "anthropic";
}

// Is a provider usable? Anthropic may authenticate via an `ant auth login` profile (no env key),
// so treat it as available; the OpenAI-compatible providers strictly need their API key.
export function providerConfigured(p = _provider) {
  if (p === "anthropic") return true;
  const cfg = OPENAI_COMPAT[p];
  return !!(cfg && process.env[cfg.keyEnv]);
}
export function providerStatus() {
  return {
    active: _provider,
    providers: PROVIDERS.map((p) => ({ id: p, label: PROVIDER_LABELS[p], configured: providerConfigured(p) })),
  };
}

// Unified completion. Returns { text, usage:{input_tokens,output_tokens}, model }.
// opts: { model, system?, messages, max_tokens?, schema?, cacheSystem? }
export async function complete({ model, system, messages, max_tokens = 1024, schema, cacheSystem } = {}) {
  const provider = providerOf(model);
  if (provider === "anthropic") return anthropicComplete({ model, system, messages, max_tokens, schema, cacheSystem });
  const cfg = OPENAI_COMPAT[provider];
  const key = process.env[cfg.keyEnv];
  if (!key) throw new Error(`${PROVIDER_LABELS[provider]} not configured: set ${cfg.keyEnv}`);
  return openaiCompatComplete({ base: cfg.base, key, model, system, messages, max_tokens, schema });
}

async function anthropicComplete({ model, system, messages, max_tokens, schema, cacheSystem }) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY or an `ant auth login` profile
  const sys = cacheSystem && typeof system === "string"
    ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
    : system;
  const req = { model, max_tokens, messages };
  if (sys) req.system = sys;
  if (schema) req.output_config = { format: { type: "json_schema", schema } };
  const res = await client.messages.create(req);
  return { text: res.content.find((b) => b.type === "text")?.text ?? "", usage: { input_tokens: res.usage?.input_tokens, output_tokens: res.usage?.output_tokens }, model };
}

// OpenAI + DeepSeek share the chat-completions contract. For structured output we ask for a JSON
// object and fold the schema into the system prompt — works on both (DeepSeek lacks strict
// json_schema). ponytail: upgrade OpenAI to response_format json_schema+strict if drift shows.
async function openaiCompatComplete({ base, key, model, system, messages, max_tokens, schema }) {
  let sys = system;
  if (schema) sys = (sys ? sys + "\n\n" : "") + "Respond with ONLY a JSON object matching this JSON schema — no prose, no markdown fences:\n" + JSON.stringify(schema);
  const oaMessages = [];
  if (sys) oaMessages.push({ role: "system", content: sys });
  for (const m of messages) oaMessages.push({ role: m.role, content: typeof m.content === "string" ? m.content : (m.content || []).map((c) => c.text || "").join("\n") });
  const body = { model, max_tokens, messages: oaMessages }; // gpt-4o & deepseek accept max_tokens
  if (schema) body.response_format = { type: "json_object" };
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${model} request failed: ${res.status} ${res.statusText} — ${await res.text().catch(() => "")}`);
  const j = await res.json();
  return { text: j.choices?.[0]?.message?.content ?? "", usage: { input_tokens: j.usage?.prompt_tokens, output_tokens: j.usage?.completion_tokens }, model };
}
