import { streamCompletions } from "./completions";
import { Fallback } from "./http";
import { factsFor, ModelFacts, talks } from "./listing";
import { AIProvider, ChatConfig, ChatEvent, Model } from "./types";

// Any server that speaks OpenAI's Chat Completions: the hosted ones in
// directory.ts, and whatever people add on /settings (vLLM, LocalAI, llama.cpp,
// LiteLLM, ...).
export function createCompatProvider(id: string, name: string, baseUrl: string, requiresKey: boolean): AIProvider {
  const root = baseUrl.replace(/\/+$/, "");
  // NanoGPT leaves prices out unless asked
  const listUrl = `${root}/models${id === "nanogpt" ? "?detailed=true" : ""}`;
  const authHeaders = (key?: string): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});

  const facts = async (model: string, key?: string): Promise<ModelFacts> => {
    const known = await factsFor(listUrl, authHeaders(key), model);
    return THINKS_HARD[id]?.test(model) ? { ...known, reasons: true, efforts: ["low", "medium", "high"] } : known;
  };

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

    facts,

    async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
      if (requiresKey && !apiKey) throw new Error(`${name} needs an API key. Add it in Settings.`);
      const known = await facts(config.model, apiKey);
      const effort = compatEffort(config, known.efforts);
      const extra = {
        ...(id === "gemini" ? googleThinking(config.model, effort) : effort),
        // With tools it wants all of its earlier thinking back, and nobody keeps that
        ...(id === "deepseek" && config.toolbox && { thinking: { type: "disabled" } }),
      };
      yield* streamCompletions(name, root, authHeaders(apiKey), config, extra, {
        facts: known,
        fallbacks: id === "gemini" ? googleFallbacks(effort) : [],
      });
    },
  };
}

// Models that think hard when nothing is asked, on vendors whose list doesn't
// say so. Gemini 2, the Flash-Lites and Gemma hardly think unless told to.
const THINKS_HARD: Record<string, RegExp> = {
  gemini: /gemini-(?!2|.*lite)/,
  mistral: /^(mistral-large(-4|$)|zai-glm-5)/,
};

// `low` is only sent where the model is known to take levels, as the least of
// them it has. Servers that don't know the parameter may refuse the request,
// and it could start a model thinking that otherwise wouldn't.
export const compatEffort = ({ effort = "low" }: ChatConfig, efforts: string[] = []): { reasoning_effort?: string } => {
  const level = effort === "max" ? "high" : effort !== "low" ? effort : ["low", "none", "medium", "high"].find((e) => efforts.includes(e));
  return level ? { reasoning_effort: level } : {};
};

// Google's way of asking for thought summaries. It refuses reasoning_effort
// next to this, so the level goes in here too. Gemini 2.5 counts tokens; these
// are the numbers Google itself turns reasoning_effort into.
const GOOGLE_BUDGET: Record<string, number> = { medium: 8192, high: 24576 };

function googleThinking(model: string, { reasoning_effort: level }: { reasoning_effort?: string }) {
  const amount = !level ? {} : /gemini-2/.test(model) ? { thinking_budget: GOOGLE_BUDGET[level] } : { thinking_level: level };
  return { extra_body: { google: { thinking_config: { ...amount, include_thoughts: true } } } };
}

const googleFallbacks = (effort: { reasoning_effort?: string }): Fallback[] => [
  { match: /extra_body|thinking/i, apply: (b) => { delete b.extra_body; Object.assign(b, effort); } },
  { match: /thinking/i, apply: (b) => { delete b.reasoning_effort; } },
];
