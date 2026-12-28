import { dropping, thinkingTokenBudget } from "./http";
import { OPENAI_REASONING } from "./knobs";
import { streamResponses } from "./responses";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

// GET /models lists everything the key can touch. Keep the text models.
const CHAT_MODEL = /^(ft:)?(gpt-|chat-latest|o\d)/;
const NOT_CHAT =
  /image|audio|realtime|transcribe|translate|whisper|tts|live|search|instruct|rosalind|deep-research/;


export const openai: AIProvider = {
  name: "OpenAI",
  id: "openai",
  baseUrl: "https://api.openai.com/v1",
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
      return (data.data || [])
        .filter((m: any) => CHAT_MODEL.test(m.id) && !NOT_CHAT.test(m.id))
        .map((m: any) => ({
          id: m.id,
          name: m.id,
          provider: "openai",
        }));
    } catch {
      return [];
    }
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    const reasoning = OPENAI_REASONING.test(config.model);

    yield* streamResponses(
      this.name,
      `${this.baseUrl}/responses`,
      { Authorization: `Bearer ${apiKey}` },
      config,
      {
        max_output_tokens: reasoning ? thinkingTokenBudget(config) : config.maxTokens ?? 1024,
        ...(reasoning
          ? { reasoning: { effort: config.effort === "max" ? "xhigh" : config.effort ?? "low", summary: "auto" } }
          : { temperature: config.temperature ?? 0.7 }),
        store: false,
        prompt_cache_key: config.cacheKey,
      },
      {
        search: {
          tool: { type: "web_search", search_context_size: "low" },
          extra: { include: ["web_search_call.action.sources"], max_tool_calls: 4 },
        },
        cacheBreakpoints: /^gpt-(5\.[6-9]|[6-9])/.test(config.model),
        fallbacks: [
        // Summaries need a verified organization
        { match: /summar/i, apply: (b) => { delete b.reasoning?.summary; } },
        // Only what was asked for: the error lists every level the model does take
        ...(config.effort === "max" ? [{ match: /xhigh/i, apply: (b: any) => { if (b.reasoning) b.reasoning.effort = "high"; } }] : []),
        // The pro models start at medium
        ...((config.effort ?? "low") === "low" ? [{
          match: /\blow\b/i,
          apply: (b: any) => {
            if (!b.reasoning) return;
            b.reasoning.effort = "medium";
            b.max_output_tokens = thinkingTokenBudget({ ...config, effort: "medium" });
          },
        }] : []),
        ...dropping("reasoning", "temperature"),
        ],
      }
    );
  },
};
