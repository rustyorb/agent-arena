import { canThink } from "@/lib/local-models";
import { streamCompletions } from "./completions";
import { compatEffort } from "./compat";
import { askLmStudio, lmStudioModels, thinkFor } from "./local";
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
      const known = await lmStudioModels(this.baseUrl).catch(() => []);
      return (data.data || [])
        .filter((m: any) => known.find((k) => k.id === m.id)?.chats !== false)
        .map((m: any) => ({ id: m.id, name: m.id, provider: "lmstudio" }));
    } catch {
      return [];
    }
  },

  facts(model: string) {
    return askLmStudio(this.baseUrl, model);
  },

  async *chat(config: ChatConfig): AsyncGenerator<ChatEvent> {
    const facts = await askLmStudio(this.baseUrl, config.model);
    yield* streamCompletions(this.name, this.baseUrl, {}, config, effortFor(config, facts.thinks), { facts, dropsTools: true });
  },
};

// Its list calls it "off", but here that does nothing and "none" is what turns
// thinking off. Some engines ignore both, and then the thinking limit steps in.
function effortFor(config: ChatConfig, thinks?: Array<boolean | string>): { reasoning_effort?: string } {
  if (!thinks) return compatEffort(config);
  if (!canThink(thinks)) return {};
  const value = thinkFor(config.effort ?? "low", thinks);
  if (value === false) return { reasoning_effort: "none" };
  return typeof value === "string" ? { reasoning_effort: value } : compatEffort(config);
}
