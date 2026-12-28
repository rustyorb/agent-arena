// Which settings still do something on which model. Safe to import in the browser.

// GPT-5 and later, and the o-series, reason before answering and reject
// sampling params.
export const OPENAI_REASONING = /^(ft:)?(gpt-([5-9]|\d\d)|o\d)/;

export const honorsTemperature = (provider: string, model: string) =>
  provider !== "anthropic" && !(provider === "openai" && OPENAI_REASONING.test(model));
