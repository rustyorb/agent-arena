import { streamCompletions } from "./completions";
import { factsFor } from "./listing";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

export const openrouter: AIProvider = {
  name: "OpenRouter",
  id: "openrouter",
  baseUrl: "https://openrouter.ai/api/v1",
  requiresKey: true,

  async validateKey(key: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/key`, {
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
        name: m.name || m.id,
        provider: "openrouter",
      }));
    } catch {
      return [];
    }
  },

  facts(model, key) {
    return factsFor(`${this.baseUrl}/models`, key ? { Authorization: `Bearer ${key}` } : {}, model);
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    const facts = await this.facts!(config.model, apiKey);
    const effort = config.effort === "max" ? "xhigh" : config.effort ?? "low";
    yield* streamCompletions(this.name, this.baseUrl, { Authorization: `Bearer ${apiKey}` }, config, {
      reasoning: { effort },
      ...(config.webSearch && facts.tools !== false && { stop_server_tools_when: [{ type: "step_count_is", step_count: 4 }] }),
    }, {
      facts,
      serverTools: [{ type: "openrouter:web_search", parameters: { max_results: 5, max_uses: 3, max_total_results: 15 } }],
    });
  },
};
