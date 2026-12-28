// Which model to suggest for reading along with a chat: the job is small and
// comes back every turn, so a cheap one, or else one on this computer.
import type { ConnectedProvider } from "@/lib/connected-models";
import { isAgent, isLocal } from "@/lib/providers/directory";

const CHEAP: Array<[provider: string, model: RegExp]> = [
  ["anthropic", /haiku-5-5/],
  ["openai", /^gpt-6-luna/],
  ["openrouter", /claude-haiku-5\.5|gpt-6-luna|deepseek-v4\.1-flash/],
  ["gemini", /flash-lite/],
];

export const reads = (model: string) => !/embed|rerank|bge|minilm/i.test(model);

export function suggestReader(connected: ConnectedProvider[]): string | undefined {
  const find = (provider: string, model: RegExp) => connected.find((p) => p.provider === provider)?.models.find((m) => model.test(m.id));
  for (const [provider, model] of CHEAP) {
    const found = find(provider, model);
    if (found) return `${provider}/${found.id}`;
  }
  const local = connected.filter((p) => isLocal(p.provider));
  const other = connected.filter((p) => !isLocal(p.provider) && !isAgent(p.provider));
  for (const { provider, models } of [...local, ...other]) {
    const readers = models.filter((m) => reads(m.id));
    const found = readers.find((m) => /qwen|gemma|llama|mistral/i.test(m.id)) ?? readers[0];
    if (found) return `${provider}/${found.id}`;
  }
}
