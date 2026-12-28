import { dropping, thinkingTokenBudget } from "./http";
import { streamResponses } from "./responses";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

export const xai: AIProvider = {
  name: "X.AI (Grok)",
  id: "xai",
  baseUrl: "https://api.x.ai/v1",
  requiresKey: true,

  async validateKey(key: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(key?: string): Promise<Model[]> {
    if (!key) return [];
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.data || []).map((m: any) => ({
        id: m.id,
        name: m.id,
        provider: "xai",
      }));
    } catch {
      return [];
    }
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    yield* streamResponses(
      this.name,
      `${this.baseUrl}/responses`,
      { Authorization: `Bearer ${apiKey}` },
      config,
      {
        temperature: config.temperature ?? 0.7,
        max_output_tokens: thinkingTokenBudget(config),
        reasoning: { effort: config.effort === "max" ? "xhigh" : config.effort ?? "low", summary: "auto" },
        store: false,
        prompt_cache_key: config.cacheKey,
        // Its thinking has to go back with what its tools found
        ...((config.toolbox || config.webSearch) && { include: ["reasoning.encrypted_content"] }),
      },
      {
        search: { tool: { type: "web_search" }, extra: { max_turns: 3 } },
        fallbacks: dropping("reasoning", "temperature"),
      }
    );
  },
};
