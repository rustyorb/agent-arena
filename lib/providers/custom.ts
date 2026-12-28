import { streamCompletions } from "./completions";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

// Factory for user-defined OpenAI-compatible providers added on /settings
// (vLLM, LocalAI, text-gen-webui, llama.cpp server, LiteLLM proxies, ...).
// Speaks GET /models + POST /chat/completions with optional Bearer auth.
export function createOpenAICompatProvider(id: string, baseUrl: string): AIProvider {
  const root = baseUrl.replace(/\/+$/, "");
  const authHeaders = (key?: string): Record<string, string> =>
    key ? { Authorization: `Bearer ${key}` } : {};

  return {
    name: id,
    id,
    baseUrl: root,
    requiresKey: false,

    async validateKey(key: string): Promise<boolean> {
      try {
        const res = await fetch(`${root}/models`, { headers: authHeaders(key) });
        return res.ok;
      } catch {
        return false;
      }
    },

    async fetchModels(key?: string): Promise<Model[]> {
      try {
        const res = await fetch(`${root}/models`, { headers: authHeaders(key) });
        if (!res.ok) return [];
        const data = await res.json();
        return (data.data || []).map((m: any) => ({
          id: m.id,
          name: m.id,
          provider: id,
        }));
      } catch {
        return [];
      }
    },

    async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
      yield* streamCompletions(id, root, authHeaders(apiKey), config, localEffort(config));
    },
  };
}

// Only asked for when someone turned it up: servers that don't know the
// parameter may refuse the request.
export const localEffort = ({ effort }: ChatConfig) =>
  effort && effort !== "low" ? { reasoning_effort: effort === "max" ? "high" : effort } : {};
