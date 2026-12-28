import { DIRECTORY, isAgent } from "./directory";
import type { ModelFacts } from "./listing";

// Which settings still do something on which model. Safe to import in the browser.

// GPT-5 and later, and the o-series, reason before answering and reject
// sampling params.
export const OPENAI_REASONING = /^(ft:)?(gpt-([5-9]|\d\d)|o\d)/;

export const honorsTemperature = (provider: string, model: string) =>
  provider !== "anthropic" && !isAgent(provider) && !(provider === "openai" && OPENAI_REASONING.test(model));

// Context window, in tokens. Cautious where we can't be sure: overshooting
// fails the turn, undershooting only forgets a little early.
export function contextWindow(provider: string, model: string, localContext: number): number {
  switch (provider) {
    case "anthropic":
      return /haiku-4-5|opus-4-5/.test(model) ? 200_000 : 1_000_000;
    case "openai":
      return /gpt-4o/.test(model) ? 128_000 : /gpt-5\.[1-4]/.test(model) ? 400_000 : 1_000_000;
    case "xai":
      return /grok-4\.(3|20)/.test(model) ? 1_000_000 : 500_000;
    case "ollama":
    case "lmstudio":
      return localContext;
    default:
      // Hosted providers that publish sizes are looked up before this
      if (isAgent(provider)) return 400_000;
      return DIRECTORY.some((p) => p.id === provider) ? 128_000 : localContext;
  }
}

// The same, for a model we may know more about. What it could be given at most
// never decides how much a local one gets: all of it wouldn't fit.
export const windowOf = (provider: string, model: string, facts: ModelFacts, localContext: number) =>
  facts.context ?? Math.min(contextWindow(provider, model, localContext), facts.maxContext ?? Infinity);
