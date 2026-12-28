import { streamCompletions } from "./completions";
import { compatEffort } from "./compat";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

export const lmstudio: AIProvider = {
  name: "LM Studio",
  id: "lmstudio",
  baseUrl: process.env.LMSTUDIO_URL || "http://192.168.0.177:6969/v1",
  requiresKey: false,

  async validateKey(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/models`);
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(): Promise<Model[]> {
    try {
      const res = await fetch(`${this.baseUrl}/models`);
      if (!res.ok) return [];
      const data = await res.json();
      return (data.data || []).map((m: any) => ({
        id: m.id,
        name: m.id,
        provider: "lmstudio",
      }));
    } catch {
      return [];
    }
  },

  async *chat(config: ChatConfig): AsyncGenerator<ChatEvent> {
    yield* streamCompletions(this.name, this.baseUrl, {}, config, compatEffort(config), { dropsTools: true });
  },
};
