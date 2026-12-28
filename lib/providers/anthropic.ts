import { postJson, readJsonStream, splitSystem, thinkingTokenBudget } from "./http";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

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

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    const { system, rest } = splitSystem(config.messages);

    // Current models think by default and reject sampling params, so no
    // temperature here.
    const res = await postJson(
      this.name,
      `${this.baseUrl}/messages`,
      authHeaders(apiKey),
      {
        model: config.model,
        max_tokens: thinkingTokenBudget(config),
        thinking: { type: "adaptive", display: "summarized" },
        output_config: { effort: config.effort ?? "low" },
        ...(system && { system }),
        messages: rest.map((m, i) => ({
          role: m.role,
          content:
            config.instruction && i === rest.length - 1
              ? [
                  // Everything up to here comes back unchanged next turn
                  { type: "text", text: m.content, cache_control: { type: "ephemeral" } },
                  { type: "text", text: config.instruction },
                ]
              : m.content,
        })),
        stream: true,
      },
      {
        signal: config.signal,
        fallbacks: [
          // Models that can't go this high
          { match: /effort.*(max|xhigh)|(max|xhigh).*effort/i, apply: (b) => { b.output_config.effort = "high"; } },
          // Haiku 4.5 has no effort levels, and thinks to a token budget instead
          { match: /output_config|effort/i, apply: (b) => { delete b.output_config; } },
          {
            match: /thinking/i,
            apply: (b) => {
              if ((config.effort ?? "low") === "low") delete b.thinking;
              else b.thinking = { type: "enabled", budget_tokens: Math.floor(b.max_tokens / 2) };
            },
          },
        ],
      }
    );

    let thoughts = 0;
    const usage = { input: 0, output: 0, cached: 0, cacheWrite: 0 };
    for await (const json of readJsonStream(res)) {
      if (json.type === "message_start") {
        const u = json.message.usage;
        usage.cached = u.cache_read_input_tokens ?? 0;
        usage.cacheWrite = u.cache_creation_input_tokens ?? 0;
        usage.input = u.input_tokens + usage.cached + usage.cacheWrite;
      } else if (json.type === "message_delta") {
        usage.output = json.usage?.output_tokens ?? 0;
      } else if (json.type === "message_stop") {
        yield { type: "usage", usage };
      } else if (json.type === "content_block_start" && json.content_block?.type === "thinking") {
        if (thoughts++) yield { type: "thinking", text: "\n\n" };
      } else if (json.type === "content_block_delta") {
        if (json.delta?.thinking) yield { type: "thinking", text: json.delta.thinking };
        if (json.delta?.text) yield { type: "text", text: json.delta.text };
      } else if (json.type === "error") {
        throw new Error(`Anthropic error: ${json.error?.message}`);
      }
    }
  },
};
