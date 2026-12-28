import { postJson, readJsonStream, thinkingTokenBudget, withInstruction } from "./http";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

export const ollama: AIProvider = {
  name: "Ollama",
  id: "ollama",
  baseUrl: process.env.OLLAMA_URL || "http://192.168.0.177:11434",
  requiresKey: false,

  async validateKey(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`);
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(): Promise<Model[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`);
      if (!res.ok) return [];
      const data = await res.json();
      return (data.models || []).map((m: any) => ({
        id: m.name,
        name: m.name,
        provider: "ollama",
      }));
    } catch {
      return [];
    }
  },

  async *chat(config: ChatConfig): AsyncGenerator<ChatEvent> {
    const effort = config.effort ?? "low";
    // Only gpt-oss takes levels; everything else thinks or doesn't
    const think =
      effort === "low" ? false : /gpt-oss/i.test(config.model) ? (effort === "max" ? "high" : effort) : true;

    const res = await postJson(
      this.name,
      `${this.baseUrl}/api/chat`,
      {},
      {
        model: config.model,
        // The persona prompt stays in here as the `system` message: /api/chat
        // has no top-level `system` field and silently drops one.
        messages: withInstruction(config),
        think,
        options: {
          temperature: config.temperature ?? 0.7,
          ...(config.contextTokens ? { num_ctx: config.contextTokens } : {}),
          num_predict: think ? thinkingTokenBudget(config) : config.maxTokens ?? 1024,
          ...(config.frequencyPenalty ? { frequency_penalty: config.frequencyPenalty, repeat_penalty: 1.15 } : {}),
          ...(config.presencePenalty ? { presence_penalty: config.presencePenalty } : {}),
        },
        stream: true,
      },
      // "model does not support thinking"
      { signal: config.signal, fallbacks: [{ match: /think/i, apply: (body) => delete body.think }] }
    );

    for await (const json of readJsonStream(res, "lines")) {
      if (json.error) throw new Error(`Ollama error: ${json.error}`);
      if (json.message?.thinking) yield { type: "thinking", text: json.message.thinking };
      if (json.message?.content) yield { type: "text", text: json.message.content };
      if (json.done) {
        yield {
          type: "usage",
          usage: { input: json.prompt_eval_count ?? 0, output: json.eval_count ?? 0, cached: 0, cacheWrite: 0 },
        };
        return;
      }
    }
  },
};
