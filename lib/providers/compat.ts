import { streamCompletions } from "./completions";
import { factsFor, talks } from "./listing";
import { AIProvider, ChatConfig, ChatEvent, Model } from "./types";

// Any server that speaks OpenAI's Chat Completions: the hosted ones in
// directory.ts, and whatever people add on /settings (vLLM, LocalAI, llama.cpp,
// LiteLLM, ...).
export function createCompatProvider(id: string, name: string, baseUrl: string, requiresKey: boolean): AIProvider {
  const root = baseUrl.replace(/\/+$/, "");
  // NanoGPT leaves prices out unless asked
  const listUrl = `${root}/models${id === "nanogpt" ? "?detailed=true" : ""}`;
  const authHeaders = (key?: string): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});

  return {
    name,
    id,
    baseUrl: root,
    requiresKey,

    async validateKey(key: string): Promise<boolean> {
      try {
        const res = await fetch(listUrl, { headers: authHeaders(key) });
        if (!res.ok || !requiresKey) return res.ok;
        // Plenty of vendors show their list to anyone, so that proved nothing.
        // Ask for a chat with no messages: a bad key is turned away before the
        // empty request is, and there's nothing to bill.
        const models = ((await res.json()).data ?? []).filter(talks).slice(0, 4);
        for (const { id: model } of models) {
          const { status } = await fetch(`${root}/chat/completions`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders(key) },
            body: JSON.stringify({ model, messages: [], max_tokens: 1 }),
          });
          if (status === 401 || status === 403) return false;
          if (status < 404 || status === 422 || status === 429) return true;
          // Otherwise that model is gone or broken: ask with the next one
        }
        return true;
      } catch {
        return false;
      }
    },

    async fetchModels(key?: string): Promise<Model[]> {
      try {
        const res = await fetch(listUrl, { headers: authHeaders(key) });
        if (!res.ok) return [];
        const seen = new Set<string>();
        return ((await res.json()).data || [])
          .filter((m: any) => talks(m) && !seen.has(m.id) && seen.add(m.id))
          .map((m: any) => ({ id: m.id, name: m.name || m.display_name || m.info?.name || m.id, provider: id }));
      } catch {
        return [];
      }
    },

    facts: (model, key) => factsFor(listUrl, authHeaders(key), model),

    async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
      if (requiresKey && !apiKey) throw new Error(`${name} needs an API key. Add it in Settings.`);
      yield* streamCompletions(name, root, authHeaders(apiKey), config, {
        ...compatEffort(config),
        // Google's way of asking for thought summaries
        ...(id === "gemini" && { extra_body: { google: { thinking_config: { include_thoughts: true } } } }),
      });
    },
  };
}

// Only asked for when someone turned it up: servers that don't know the
// parameter may refuse the request.
export const compatEffort = ({ effort }: ChatConfig) =>
  effort && effort !== "low" ? { reasoning_effort: effort === "max" ? "high" : effort } : {};
