// Vendors publish prices and context sizes in their model lists, each in their
// own shape. This reads them all.
import type { Price } from "../pricing";

export interface ModelFacts {
  price?: Price;
  context?: number;
  reasons?: boolean; // can think, so its reply needs room for that
  efforts?: string[]; // the levels it takes, unless it only thinks when asked
  maxOutput?: number; // most it will write in one go
  tools?: boolean; // can use them, where the list says
  structured?: boolean; // can be held to a JSON schema. Unset where the vendor doesn't say
  // Told by local servers. `maxContext` is the most a model could be given. It
  // never decides how much that is: all of it wouldn't fit in most computers.
  maxContext?: number;
  thinks?: Array<boolean | string>; // the settings for thinking it takes; false is off
  vision?: boolean;
}

// Some quote per token, some per million
const perMillion = (value: unknown): number | undefined => {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return undefined;
  return n < 0.001 ? n * 1e6 : n;
};

// NanoGPT quotes its cache prices per thousand, and says so in the name
const perThousand = (value: unknown) => (typeof value === "number" ? value * 1000 : undefined);

const first = (...values: unknown[]) => {
  for (const v of values) {
    const n = perMillion(v);
    if (n !== undefined) return n;
  }
};

export function factsOf(m: any): ModelFacts {
  const efforts = m.reasoning_efforts ?? m.reasoning?.supported_efforts ?? m.model_spec?.capabilities?.reasoningEffortOptions;
  const thinking: ModelFacts = {
    reasons: Boolean(m.reasoning || m.supports_reasoning || m.capabilities?.reasoning || m.model_spec?.capabilities?.supportsReasoning || m.features?.includes?.("reasoning")) || undefined,
    efforts: Array.isArray(efforts) && m.reasoning?.default_enabled !== false ? efforts : undefined,
    // OpenRouter only uses servers that can write as much as was asked for
    maxOutput: m.top_provider?.max_completion_tokens ?? undefined,
    tools: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes("tools") : m.model_spec?.capabilities?.supportsFunctionCalling,
    structured: m.supported_parameters?.includes?.("structured_outputs") ?? m.model_spec?.capabilities?.supportsResponseSchema ?? m.capabilities?.structured_output,
  };
  // Hugging Face passes requests on to whichever of these is up, so count on
  // the smallest and the dearest
  if (Array.isArray(m.providers)) return { ...thinking, ...worstOf(m.providers.filter((p: any) => p.status === "live").map(factsOf)) };

  const p = m.model_spec?.pricing ?? m.metadata?.pricing ?? (Array.isArray(m.pricing) ? m.pricing[0] : m.pricing) ?? {};
  const input = first(p.input?.usd, p.prompt?.price_per_m_decimal, p.input_tokens, p.prompt, p.input, p.input_price, m.input_price);
  const output = first(p.output?.usd, p.completion?.price_per_m_decimal, p.output_tokens, p.completion, p.output, p.output_price, m.output_price);
  const cached = perThousand(p.cacheReadInputPer1kTokens) ?? first(p.cache_input?.usd, p.input_cache_read?.price_per_m_decimal, p.cache_read_tokens, p.input_cache_read, p.cached_input, p.cached_price, m.cached_price);
  const write = perThousand(p.cacheWriteInputPer1kTokens) ?? first(p.input_cache_write);
  const context =
    m.context_length ?? m.metadata?.context_length ?? m.context_window ?? m.max_model_len ?? m.info?.contextLength ?? m.model_spec?.availableContextTokens ?? m.context_size ?? m.max_context_length;

  return {
    ...thinking,
    price: input !== undefined && output !== undefined ? { input, output, cached: cached ?? input, write: write ?? input } : undefined,
    context: typeof context === "number" && context > 0 ? context : undefined,
  };
}

function worstOf(all: ModelFacts[]): ModelFacts {
  const prices = all.flatMap((f) => f.price ?? []);
  const contexts = all.flatMap((f) => f.context ?? []);
  const top = (key: "input" | "output" | "cached" | "write") => Math.max(...prices.map((p) => p[key]));
  return {
    price: prices.length ? { input: top("input"), output: top("output"), cached: top("cached"), write: top("write") } : undefined,
    context: contexts.length ? Math.min(...contexts) : undefined,
  };
}

// Lists mix in models that draw, listen or embed
export function talks(m: any): boolean {
  const makes = m.architecture?.output_modalities;
  if (Array.isArray(makes) && !makes.includes("text")) return false;
  if (typeof m.type === "string" && /image|audio|video|embed|speech|rerank|transcri|realtime|ocr|moderation|batch|decision/i.test(m.type)) return false;
  if (typeof m.api === "string" && m.api !== "chat") return false;
  const tags: unknown = m.metadata?.tags;
  if (Array.isArray(tags) && tags.length > 0 && !tags.includes("chat")) return false;
  return !/embed|rerank|whisper|tts|t2v|i2v|text-to-|stable-diffusion|flux|image|imagen|veo|lyria|transcri|-live|native-audio|robotics|computer-use|guard|moderation|gemini-decision|-ocr|nano-banana|omni/i.test(m.id);
}

const SIX_HOURS = 6 * 3600 * 1000;
const cache = new Map<string, { at: number; facts: Promise<Map<string, ModelFacts>> }>();

// Looked up at turn time, so prices are the vendor's own and current
export async function factsFor(listUrl: string, headers: Record<string, string>, model: string): Promise<ModelFacts> {
  let entry = cache.get(listUrl);
  if (!entry || Date.now() - entry.at > SIX_HOURS) {
    const facts = fetch(listUrl, { headers, signal: AbortSignal.timeout(8000) })
      .then(async (res) => new Map<string, ModelFacts>((await res.json()).data.map((m: any) => [m.id, factsOf(m)])))
      .catch(() => {
        cache.delete(listUrl);
        return new Map<string, ModelFacts>();
      });
    entry = { at: Date.now(), facts };
    cache.set(listUrl, entry);
  }
  return (await entry.facts).get(model) ?? {};
}
