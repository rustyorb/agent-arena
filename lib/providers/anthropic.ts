import { AIProvider, Model, ChatConfig } from "./types";
import { postDroppingRejected, thinkingTokenBudget } from "./http";

// Used only when GET /models can't be reached (or there's no key yet)
const FALLBACK_MODELS = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
].map((m): Model => ({ ...m, provider: "anthropic" }));

const authHeaders = (key: string) => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
});

export const anthropic: AIProvider = {
  name: "Anthropic",
  id: "anthropic",
  baseUrl: "https://api.anthropic.com/v1",
  requiresKey: true,

  async validateKey(key: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/models`, { headers: authHeaders(key) });
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(key?: string): Promise<Model[]> {
    if (!key) return FALLBACK_MODELS;
    try {
      const res = await fetch(`${this.baseUrl}/models?limit=1000`, { headers: authHeaders(key) });
      if (!res.ok) return FALLBACK_MODELS;
      const data = await res.json();
      return (data.data || []).map((m: any) => ({
        id: m.id,
        name: m.display_name || m.id,
        provider: "anthropic",
      }));
    } catch {
      return FALLBACK_MODELS;
    }
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<string> {
    if (!apiKey) throw new Error("API key required");

    // Convert messages - Anthropic needs system separate
    const systemMsg = config.messages.find((m) => m.role === "system");
    const otherMsgs = config.messages.filter((m) => m.role !== "system");

    // Current models think by default and reject sampling params, so no
    // temperature here. Older ones (Haiku 4.5) reject `effort` instead.
    const res = await postDroppingRejected(
      "Anthropic",
      `${this.baseUrl}/messages`,
      authHeaders(apiKey),
      {
        model: config.model,
        max_tokens: thinkingTokenBudget(config.maxTokens),
        output_config: { effort: "low" },
        ...(systemMsg && { system: systemMsg.content }),
        messages: otherMsgs.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
        stream: true,
      },
      { output_config: /output_config|effort/i }
    );
    if (!res.body) throw new Error("No response body");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const data = line.slice(6);
          try {
            const json = JSON.parse(data);
            if (json.type === "content_block_delta") {
              const text = json.delta?.text;
              if (text) yield text;
            }
          } catch {}
        }
      }
    }
  },
};
