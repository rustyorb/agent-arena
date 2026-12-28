// Vendors publish prices and context sizes in their model lists, each in their
// own shape. This reads them all.
import type { Price } from "../pricing";

export interface ModelFacts {
  price?: Price;
  context?: number;
}

// Some quote per token, some per million
const perMillion = (value: unknown): number | undefined => {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return undefined;
  return n < 0.001 ? n * 1e6 : n;
};

const first = (...values: unknown[]) => {
  for (const v of values) {
    const n = perMillion(v);
    if (n !== undefined) return n;
  }
};

export function factsOf(m: any): ModelFacts {
  const p = m.model_spec?.pricing ?? m.metadata?.pricing ?? (Array.isArray(m.pricing) ? m.pricing[0] : m.pricing) ?? {};
  const input = first(p.input?.usd, p.prompt?.price_per_m_decimal, p.input_tokens, p.prompt, p.input, p.input_price, m.input_price);
  const output = first(p.output?.usd, p.completion?.price_per_m_decimal, p.output_tokens, p.completion, p.output, p.output_price, m.output_price);
  const cached = first(p.cache_input?.usd, p.input_cache_read?.price_per_m_decimal, p.cache_read_tokens, p.input_cache_read, p.cached_input, p.cached_price, m.cached_price);
  const context =
    m.context_length ?? m.metadata?.context_length ?? m.context_window ?? m.max_model_len ?? m.info?.contextLength ?? m.model_spec?.availableContextTokens;

  return {
    price: input !== undefined && output !== undefined ? { input, output, cached: cached ?? input, write: input } : undefined,
    context: typeof context === "number" && context > 0 ? context : undefined,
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
