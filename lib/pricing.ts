// What a turn cost. US dollars per million tokens, from each vendor's pricing
// page on 2026-12-28. Safe to import in the browser.

export interface Usage {
  input: number; // everything sent, cached or not
  cached: number; // of that, read from a prompt cache
  cacheWrite: number; // of that, written to one
  output: number; // includes thinking
  searches?: number; // web searches the vendor ran and charges for
  cost?: number; // when the provider says so itself
}

interface Rate {
  input: number;
  cached: number;
  write: number;
  output: number;
}
export interface Price extends Rate {
  long?: Rate & { over: number }; // some models charge more past a prompt size
}

const rate = (input: number, output: number, cached = input / 10, write = input * 1.25): Rate => ({ input, output, cached, write });

// First match wins, so newer and more specific names come first
const PRICES: Record<string, Array<[RegExp, Price]>> = {
  anthropic: [
    [/^claude-(fable|mythos)-5-2/, rate(8, 40, 0.2)],
    [/^claude-(fable|mythos)-5-1/, rate(10, 50, 0.25)],
    [/^claude-(fable|mythos)-5/, rate(10, 50)],
    [/^claude-opus-5-[56]/, rate(4, 20, 0.2)],
    [/^claude-opus-(5|4-[5-8])/, rate(5, 25)],
    [/^claude-sonnet-5-[56]/, rate(2, 10, 0.1)],
    [/^claude-sonnet-5/, rate(2, 10)],
    [/^claude-sonnet-4/, rate(3, 15)],
    [/^claude-haiku-5-5/, { ...rate(0.1, 0.5), long: { over: 100_000, ...rate(0.5, 2.5) } }],
    [/^claude-haiku-4-5/, rate(1, 5)],
  ],
  openai: [
    [/^gpt-6\.[23]-astra/, { ...rate(8, 40, 0.4), long: { over: 272_000, ...rate(16, 60, 0.8) } }],
    [/^gpt-6-astra/, { ...rate(10, 50), long: { over: 272_000, ...rate(20, 75) } }],
    [/^gpt-6\.[12]-sol/, { ...rate(2, 10, 0.1), long: { over: 272_000, ...rate(4, 15, 0.2) } }],
    [/^gpt-6-sol/, { ...rate(2, 10), long: { over: 272_000, ...rate(4, 15) } }],
    [/^gpt-6\.1-terra/, { ...rate(1, 5, 0.05), long: { over: 272_000, ...rate(2, 7.5, 0.1) } }],
    [/^gpt-6-luna/, { ...rate(0.1, 0.5), long: { over: 272_000, ...rate(0.2, 0.75) } }],
    [/^gpt-5\.6-sol/, { ...rate(5, 30), long: { over: 272_000, ...rate(10, 45) } }],
    [/^gpt-5\.6-terra/, { ...rate(2, 12), long: { over: 272_000, ...rate(4, 18) } }],
    [/^gpt-5\.6-luna/, { ...rate(0.2, 1.2), long: { over: 272_000, ...rate(0.4, 1.8) } }],
    [/^gpt-5\.5-pro/, { ...rate(30, 180, 30), long: { over: 272_000, ...rate(60, 270, 60) } }],
    [/^gpt-5\.5/, { ...rate(5, 30), long: { over: 272_000, ...rate(10, 45) } }],
    [/^gpt-5\.4-mini/, rate(0.75, 4.5)],
    [/^gpt-5\.4-nano/, rate(0.2, 1.25)],
    [/^gpt-5\.4-pro/, { ...rate(30, 180, 30), long: { over: 272_000, ...rate(60, 270, 60) } }],
    [/^gpt-5\.4/, { ...rate(2.5, 15), long: { over: 272_000, ...rate(5, 22.5) } }],
    [/^gpt-5\.2-pro/, rate(21, 168, 21)],
    [/^gpt-5\.2/, rate(1.75, 14)],
    [/^gpt-5\.1/, rate(1.25, 10)],
    [/^gpt-4\.1-mini/, rate(0.4, 1.6, 0.1, 0.4)],
    [/^gpt-4\.1/, rate(2, 8, 0.5, 2)],
    [/^gpt-4o-mini/, rate(0.15, 0.6, 0.075, 0.15)],
    [/^gpt-4o/, rate(2.5, 10, 1.25, 2.5)],
  ],
  gemini: [
    [/gemini-4-carbon/, rate(4, 20, 0.2, 4)],
    [/gemini-4-neon/, rate(3, 15, 0.15, 3)],
    [/gemini-(helium|4-hydrogen)/, rate(1.5, 7.5, 0.075, 1.5)],
    [/gemini-3\.[68]-flash/, rate(1.5, 7.5, 0.15, 1.5)], // from 2027-01-01, half that before
    [/gemini-3\.1-flash-lite/, rate(0.25, 1.5, 0.025, 0.25)],
    [/gemini-3-flash/, rate(0.5, 3, 0.05, 0.5)],
    [/gemini-3\.5-flash-lite/, rate(0.3, 2.5, 0.03, 0.3)],
    [/gemini-3\.1-pro/, { ...rate(2, 12, 0.2, 2), long: { over: 200_000, ...rate(4, 18, 0.4, 4) } }],
    [/gemini-2\.5-flash-lite/, rate(0.1, 0.4, 0.01, 0.1)],
  ],
  xai: [
    [/^grok-4\.[67]/, { ...rate(2, 6, 0.5, 2), long: { over: 200_000, ...rate(4, 12, 1, 4) } }],
    [/^grok-4\.5/, { ...rate(2, 6, 0.3, 2), long: { over: 200_000, ...rate(4, 12, 0.6, 4) } }],
    [/^grok-4\.(3|20)/, { ...rate(1.25, 2.5, 0.2, 1.25), long: { over: 200_000, ...rate(2.5, 5, 0.4, 2.5) } }],
  ],
};

const FREE = new Set(["ollama", "lmstudio", "claude-code", "codex-cli", "grok-cli", "gemini-cli"]);

// null means we don't know, which is not the same as free
export function priceOf(provider: string, model: string): Price | null {
  if (FREE.has(provider)) return rate(0, 0);
  return PRICES[provider]?.find(([name]) => name.test(model))?.[1] ?? null;
}

// Dollars per web search, on top of the tokens. OpenAI's small older models pay
// for a fixed 8,000 tokens of results with each.
const searchFee = (provider: string, model: string, input: number) =>
  provider === "anthropic" || provider === "openai" ? 0.01 + (/^gpt-4(o|\.1)-mini/.test(model) ? (8000 * input) / 1e6 : 0) : 0;

// `published` is the vendor's own live price, when their model list has one
export function costOf(provider: string, model: string, usage: Usage, published?: Price): number | null {
  if (usage.cost !== undefined) return usage.cost;
  const price = published ?? priceOf(provider, model);
  if (!price) return null;
  const r = price.long && usage.input > price.long.over ? price.long : price;
  const fresh = Math.max(0, usage.input - usage.cached - usage.cacheWrite);
  const tokens = (fresh * r.input + usage.cached * r.cached + usage.cacheWrite * r.write + usage.output * r.output) / 1e6;
  return tokens + (usage.searches ?? 0) * searchFee(provider, model, r.input);
}

// How long a cached prompt stays around, in minutes. Five where the vendor
// doesn't promise more.
const cacheMinutes = (provider: string, model: string) =>
  provider === "openai" && /^gpt-(5\.[6-9]|[6-9])/.test(model) ? 30 : 5;

// What sending a prompt will cost, before any reply. `last` is the speaker's
// previous message: when that one was read from a cache and it's recent, all
// it sent will be read from there again, and only the rest is new.
export function promptCost(
  provider: string,
  model: string,
  tokens: number,
  published?: Price,
  last?: { model: string; inputTokens: number | null; cachedTokens: number | null; createdAt: Date }
): number | null {
  const warm =
    last?.cachedTokens &&
    last.model === `${provider}/${model}` && // caches aren't shared between models
    Date.now() - last.createdAt.getTime() < cacheMinutes(provider, model) * 60_000;
  const cached = warm ? Math.min(tokens, last.inputTokens ?? 0) : 0;
  return costOf(provider, model, { input: tokens, cached, cacheWrite: 0, output: 0 }, published);
}

// Close enough for deciding what fits. Never used for billing.
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

export const dollars = (n: number) =>
  n === 0 ? "$0" : n < 0.01 ? "under 1¢" : n < 1 ? `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}¢` : `$${n.toFixed(2)}`;
