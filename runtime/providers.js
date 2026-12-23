/**
 * Shared BYOK provider list + key-prefix auto-detection for the main site and the peer site.
 * Prefix rules (identical on both sites):
 *   sk-or-...            -> OpenRouter
 *   sk-... (not sk-or-)  -> OpenAI (legacy sk- keys and sk-proj- keys alike)
 *   otk_... or anything else -> Mozilla Otari
 */
export const PROVIDERS = {
  "mozilla-otari": { label: "Mozilla Otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  "custom-openai-compatible": { label: "Custom OpenAI-compatible", baseUrl: "", model: "gpt-4o-mini" }
};

export function detectProviderFromKey(apiKey) {
  const k = String(apiKey || "").trim();
  if (k.startsWith("sk-or-")) return "openrouter";
  if (k.startsWith("sk-")) return "openai";
  return "mozilla-otari";
}

/** Resolve the provider to use: an explicit choice wins; otherwise detect from the key prefix. */
export function chooseProvider(selected, apiKey) {
  if (selected && selected !== "auto" && selected !== "deterministic-local" && PROVIDERS[selected]) return selected;
  return detectProviderFromKey(apiKey);
}
