import { AIProvider, Model, ChatConfig } from "./types";
import { postDroppingRejected, thinkingTokenBudget } from "./http";

// GET /models lists everything the key can touch. Keep the text models that
// answer on /chat/completions: no media models, and no -pro / -codex / -cyber
// variants, which are Responses-API only.
const CHAT_MODEL = /^(ft:)?(gpt-|chat-latest|o\d)/;
const NOT_CHAT =
  /image|audio|realtime|transcribe|translate|whisper|tts|live|search|instruct|rosalind|deep-research|-(pro|codex|cyber)\b/;

// GPT-5 and later, and the o-series, reason before answering and reject
// sampling params.
const REASONING_MODEL = /^(ft:)?(gpt-([5-9]|\d\d)|o\d)/;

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

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<string> {
    if (!apiKey) throw new Error("API key required");

    const reasoning = REASONING_MODEL.test(config.model);
    const sampling = {
      temperature: config.temperature ?? 0.7,
      ...(config.frequencyPenalty ? { frequency_penalty: config.frequencyPenalty } : {}),
      ...(config.presencePenalty ? { presence_penalty: config.presencePenalty } : {}),
    };

    const res = await postDroppingRejected(
      "OpenAI",
      `${this.baseUrl}/chat/completions`,
      { Authorization: `Bearer ${apiKey}` },
      {
        model: config.model,
        messages: config.messages,
        max_completion_tokens: reasoning
          ? thinkingTokenBudget(config.maxTokens)
          : config.maxTokens ?? 1024,
        ...(reasoning ? {} : sampling),
        stream: true,
      },
      {
        temperature: /temperature/i,
        frequency_penalty: /frequency_penalty/i,
        presence_penalty: /presence_penalty/i,
      }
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
          if (data === "[DONE]") return;
          try {
            const json = JSON.parse(data);
            const content = json.choices?.[0]?.delta?.content;
            if (content) yield content;
          } catch {}
        }
      }
    }
  },
};
