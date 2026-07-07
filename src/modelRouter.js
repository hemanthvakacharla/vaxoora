// Single source of truth for model choice (Blueprint §5). Never hardcode a model string elsewhere.
// Multi-provider: the same task maps to a model per provider. Provider is chosen at runtime
// (src/llm.js · getProvider), defaulting to Anthropic. Claude IDs verified against the Claude API
// skill (2026-07). OpenAI/DeepSeek IDs are the current stable chat models; override via env if a
// provider ships a newer flagship (OPENAI_MODEL / DEEPSEEK_MODEL apply to the reasoning tasks).
const OPENAI_FLAGSHIP = process.env.OPENAI_MODEL || "gpt-4o";      // ponytail: bump when gpt-5 etc. lands
const DEEPSEEK_REASONER = process.env.DEEPSEEK_MODEL || "deepseek-reasoner"; // R1
const DEEPSEEK_CHAT = "deepseek-chat";                             // V3

export const PROVIDER_MODELS = {
  anthropic: {
    analyze: "claude-opus-4-8", verify: "claude-opus-4-8", scope_report: "claude-opus-4-8",
    crossref: "claude-opus-4-8", draft: "claude-sonnet-5", classify: "claude-haiku-4-5-20251001",
    escalate: "claude-fable-5", progress_report: "claude-sonnet-5", release_note: "claude-opus-4-8",
    _tier: { executive: "claude-opus-4-8", engineering: "claude-sonnet-5", automation: "claude-haiku-4-5-20251001" },
  },
  openai: {
    analyze: OPENAI_FLAGSHIP, verify: OPENAI_FLAGSHIP, scope_report: OPENAI_FLAGSHIP,
    crossref: OPENAI_FLAGSHIP, draft: OPENAI_FLAGSHIP, classify: "gpt-4o-mini",
    escalate: OPENAI_FLAGSHIP, progress_report: OPENAI_FLAGSHIP, release_note: OPENAI_FLAGSHIP,
    _tier: { executive: OPENAI_FLAGSHIP, engineering: OPENAI_FLAGSHIP, automation: "gpt-4o-mini" },
  },
  deepseek: {
    analyze: DEEPSEEK_REASONER, verify: DEEPSEEK_REASONER, scope_report: DEEPSEEK_CHAT,
    crossref: DEEPSEEK_CHAT, draft: DEEPSEEK_CHAT, classify: DEEPSEEK_CHAT,
    escalate: DEEPSEEK_REASONER, progress_report: DEEPSEEK_CHAT, release_note: DEEPSEEK_REASONER,
    _tier: { executive: DEEPSEEK_REASONER, engineering: DEEPSEEK_CHAT, automation: DEEPSEEK_CHAT },
  },
};

// Backward-compatible: the original single-provider export is Anthropic's map.
export const MODELS = PROVIDER_MODELS.anthropic;

const mapFor = (provider) => PROVIDER_MODELS[provider] || PROVIDER_MODELS.anthropic;
export const modelFor = (task, provider = "anthropic") => mapFor(provider)[task] ?? mapFor(provider).analyze;

// EDOS (V2): agent org-chart tiers → model, per provider. Escalation reuses the provider's `escalate`.
export const TIER_MODEL = PROVIDER_MODELS.anthropic._tier;
export const modelForTier = (tier, provider = "anthropic") => mapFor(provider)._tier[tier] ?? modelFor("escalate", provider);
