import { streamCompletions } from "./completions";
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

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    const effort = config.effort === "max" ? "xhigh" : config.effort ?? "low";
    yield* streamCompletions(this.name, this.baseUrl, { Authorization: `Bearer ${apiKey}` }, config, {
      reasoning: { effort },
    });
  },
};
