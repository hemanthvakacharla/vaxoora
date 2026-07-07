// LLM provider dispatcher self-check: provider inference, model routing per provider, the
// OpenAI-compatible request shape (system+schema folding, bearer auth, max_tokens), error surfacing,
// and configured-gating. No network — global.fetch stubbed; Anthropic path not exercised (needs SDK).
import assert from "node:assert";

const llm = await import("./src/llm.js");
const { modelFor, modelForTier } = await import("./src/modelRouter.js");

// --- provider inference from model id ---
assert.equal(llm.providerOf("claude-opus-4-8"), "anthropic");
assert.equal(llm.providerOf("gpt-4o"), "openai");
assert.equal(llm.providerOf("o1-mini"), "openai");
assert.equal(llm.providerOf("deepseek-reasoner"), "deepseek");

// --- provider selection + per-provider model routing ---
assert.equal(llm.getProvider(), "anthropic", "defaults to anthropic");
assert.throws(() => llm.setProvider("bard"), /unknown LLM provider/);
llm.setProvider("openai");
assert.equal(llm.modelForTask("analyze"), "gpt-4o", "openai analyze → gpt-4o");
assert.equal(llm.modelForTask("classify"), "gpt-4o-mini", "openai cheap → mini");
assert.equal(llm.modelForTierActive("automation"), "gpt-4o-mini");
llm.setProvider("deepseek");
assert.equal(llm.modelForTask("analyze"), "deepseek-reasoner");
assert.equal(llm.modelForTask("draft"), "deepseek-chat");
// modelRouter stays provider-explicit + Anthropic-default
assert.equal(modelFor("analyze"), "claude-opus-4-8");
assert.equal(modelFor("analyze", "openai"), "gpt-4o");
assert.equal(modelForTier("engineering", "deepseek"), "deepseek-chat");

// --- configured gating ---
delete process.env.OPENAI_API_KEY; delete process.env.DEEPSEEK_API_KEY;
assert.equal(llm.providerConfigured("anthropic"), true, "anthropic always available (profile or key)");
assert.equal(llm.providerConfigured("openai"), false, "no OPENAI_API_KEY → not configured");
await assert.rejects(() => llm.complete({ model: "gpt-4o", messages: [{ role: "user", content: "hi" }] }), /OPENAI_API_KEY/);

// --- OpenAI-compatible request shape (stub fetch) ---
process.env.OPENAI_API_KEY = "sk-test";
let captured = null;
global.fetch = async (url, init) => { captured = { url, init, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }) }; };
const schema = { type: "object", properties: { ok: { type: "boolean" } } };
const out = await llm.complete({ model: "gpt-4o", system: "You are terse.", schema, max_tokens: 256, messages: [{ role: "user", content: "go" }] });
assert.ok(captured.url.endsWith("/chat/completions"), "hits chat/completions");
assert.equal(captured.init.headers.Authorization, "Bearer sk-test", "bearer auth");
assert.equal(captured.body.model, "gpt-4o");
assert.equal(captured.body.max_tokens, 256);
assert.deepEqual(captured.body.response_format, { type: "json_object" }, "schema → json_object mode");
assert.equal(captured.body.messages[0].role, "system");
assert.ok(/JSON schema/.test(captured.body.messages[0].content), "schema folded into system prompt");
assert.equal(out.text, '{"ok":true}');
assert.equal(out.usage.input_tokens, 5);

// --- DeepSeek uses its base URL + key ---
process.env.DEEPSEEK_API_KEY = "ds-test";
await llm.complete({ model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] });
assert.ok(captured.url.startsWith("https://api.deepseek.com"), "deepseek base url");
assert.equal(captured.init.headers.Authorization, "Bearer ds-test");

// --- non-ok surfaces status ---
global.fetch = async () => ({ ok: false, status: 429, statusText: "Too Many Requests", text: async () => "rate limited" });
await assert.rejects(() => llm.complete({ model: "gpt-4o", messages: [{ role: "user", content: "x" }] }), /request failed: 429/);

llm.setProvider("anthropic"); // restore default
console.log("test-llm: OK");
