// What a turn cost. US dollars per million tokens, from each vendor's pricing
// page on 2026-12-28. Safe to import in the browser.

export interface Usage {
  input: number; // everything sent, cached or not
  cached: number; // of that, read from a prompt cache
  cacheWrite: number; // of that, written to one
  output: number; // includes thinking
  cost?: number; // when the provider says so itself
}

interface Rate {
  input: number;
  cached: number;
  write: number;
  output: number;
}
interface Price extends Rate {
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
  xai: [
    [/^grok-4\.[67]/, { ...rate(2, 6, 0.5, 2), long: { over: 200_000, ...rate(4, 12, 1, 4) } }],
    [/^grok-4\.5/, { ...rate(2, 6, 0.3, 2), long: { over: 200_000, ...rate(4, 12, 0.6, 4) } }],
    [/^grok-4\.(3|20)/, { ...rate(1.25, 2.5, 0.2, 1.25), long: { over: 200_000, ...rate(2.5, 5, 0.4, 2.5) } }],
  ],
};

const FREE = new Set(["ollama", "lmstudio"]);

// null means we don't know, which is not the same as free
export function priceOf(provider: string, model: string): Price | null {
  if (FREE.has(provider)) return rate(0, 0);
  return PRICES[provider]?.find(([name]) => name.test(model))?.[1] ?? null;
}

export function costOf(provider: string, model: string, usage: Usage): number | null {
  if (usage.cost !== undefined) return usage.cost;
  const price = priceOf(provider, model);
  if (!price) return null;
  const r = price.long && usage.input > price.long.over ? price.long : price;
  const fresh = Math.max(0, usage.input - usage.cached - usage.cacheWrite);
  return (fresh * r.input + usage.cached * r.cached + usage.cacheWrite * r.write + usage.output * r.output) / 1e6;
}

// Close enough for deciding what fits. Never used for billing.
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

export const dollars = (n: number) =>
  n === 0 ? "$0" : n < 0.01 ? "under 1¢" : n < 1 ? `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}¢` : `$${n.toFixed(2)}`;
