import { NO_TOOLS } from "./completions";
import { steppingDown } from "./format";
import { noTools, postJson, readJsonStream, replyBudget, withInstruction } from "./http";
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

    const { toolbox } = config;
    const body: Record<string, any> = {
      model: config.model,
      // The persona prompt stays in here as the `system` message: /api/chat
      // has no top-level `system` field and silently drops one.
      messages: withInstruction(config),
      think,
      ...(config.format && { format: config.format.schema }),
      options: {
        temperature: config.temperature ?? 0.7,
        ...(config.contextTokens ? { num_ctx: config.contextTokens } : {}),
        num_predict: replyBudget(config, config.contextTokens),
        ...(config.frequencyPenalty ? { frequency_penalty: config.frequencyPenalty, repeat_penalty: 1.15 } : {}),
        ...(config.presencePenalty ? { presence_penalty: config.presencePenalty } : {}),
      },
      ...(toolbox && { tools: toolbox.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) }),
      stream: true,
    };

    for (let step = 1; ; step++) {
      const res = await postJson(this.name, `${this.baseUrl}/api/chat`, {}, body, {
        signal: config.signal,
        fallbacks: step > 1 ? [] : [
          ...steppingDown((b) => { if (b.format) b.format = "json"; }, (b) => { delete b.format; }),
          { match: NO_TOOLS, apply: (b) => { delete b.tools; } },
          // "model does not support thinking"
          { match: /think/i, apply: (b) => { delete b.think; } },
        ],
      });
      if (step === 1 && toolbox && !body.tools) yield noTools;

      const message = { role: "assistant", content: "", thinking: "", tool_calls: [] as any[] };
      for await (const json of readJsonStream(res, "lines")) {
        if (json.error) throw new Error(`Ollama error: ${json.error}`);
        if (json.message?.thinking) {
          message.thinking += json.message.thinking;
          yield { type: "thinking", text: json.message.thinking };
        }
        if (json.message?.content) {
          message.content += json.message.content;
          yield { type: "text", text: json.message.content };
        }
        message.tool_calls.push(...(json.message?.tool_calls ?? []));
        if (json.done) {
          yield { type: "stop", reason: json.done_reason === "length" ? "length" : "end" };
          yield {
            type: "usage",
            usage: { input: json.prompt_eval_count ?? 0, output: json.eval_count ?? 0, cached: 0, cacheWrite: 0 },
          };
          break;
        }
      }
      const calls = message.tool_calls;
      if (!calls.length || !toolbox) return;
      if (message.content.trim()) yield { type: "aside" };

      const { results, last } = yield* toolbox.run(calls.map((c) => ({ name: c.function.name, args: c.function.arguments })), step, config.signal);
      body.messages = [...body.messages, message, ...calls.map((c, i) => ({ role: "tool", tool_name: c.function.name, content: results[i].text }))];
      // It has no way to forbid tools, other than not having any
      if (last) delete body.tools;
    }
  },
};
