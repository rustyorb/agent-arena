// Which model to suggest for reading along with a chat: the job is small and
// comes back every turn, so a cheap one, or else one on this computer.
import type { ConnectedProvider } from "@/lib/connected-models";
import { isAgent, isLocal } from "@/lib/providers/directory";

// Small and good enough, whoever sells it. Best first.
const CHEAP = [/claude-haiku-5[.-]5$/, /gpt-6-luna$/, /deepseek-v4\.1-flash/, /gemini-[\d.]+-flash-lite$/];

export const reads = (model: string) => !/embed|rerank|bge|minilm/i.test(model);

export function suggestReader(connected: ConnectedProvider[]): string | undefined {
  // The makers themselves before the shops that resell them
  const cloud = connected.filter((p) => !isLocal(p.provider) && !isAgent(p.provider));
  const makers = ["anthropic", "openai", "deepseek", "gemini"];
  cloud.sort((a, b) => Number(makers.includes(b.provider)) - Number(makers.includes(a.provider)));
  for (const cheap of CHEAP) {
    for (const { provider, models } of cloud) {
      const found = models.find((m) => cheap.test(m.id));
      if (found) return `${provider}/${found.id}`;
    }
  }
  const local = connected.filter((p) => isLocal(p.provider));
  for (const { provider, models } of [...local, ...cloud]) {
    const readers = models.filter((m) => reads(m.id));
    const found = readers.find((m) => /qwen|gemma|llama|mistral/i.test(m.id)) ?? readers[0];
    if (found) return `${provider}/${found.id}`;
  }
}
