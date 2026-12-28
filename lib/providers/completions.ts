// OpenAI-style Chat Completions, spoken by OpenRouter, LM Studio and every
// custom provider.
import { dropping, postJson, readJsonStream, withInstruction } from "./http";
import { ChatConfig, ChatEvent } from "./types";

export async function* streamCompletions(
  name: string,
  baseUrl: string,
  headers: Record<string, string>,
  config: ChatConfig,
  extra: Record<string, unknown> = {}
): AsyncGenerator<ChatEvent> {
  const res = await postJson(
    name,
    `${baseUrl}/chat/completions`,
    headers,
    {
      model: config.model,
      messages: withInstruction(config),
      temperature: config.temperature ?? 0.7,
      max_tokens: config.maxTokens ?? 1024,
      ...(config.frequencyPenalty ? { frequency_penalty: config.frequencyPenalty } : {}),
      ...(config.presencePenalty ? { presence_penalty: config.presencePenalty } : {}),
      stream: true,
      stream_options: { include_usage: true },
      ...extra,
    },
    { signal: config.signal, fallbacks: dropping("stream_options", "reasoning_effort", "reasoning") }
  );

  for await (const json of readJsonStream(res)) {
    if (json.error) throw new Error(`${name} error: ${json.error.message ?? json.error}`);
    if (json.usage) {
      const { prompt_tokens = 0, completion_tokens = 0, prompt_tokens_details: d, cost } = json.usage;
      yield {
        type: "usage",
        usage: {
          input: prompt_tokens, output: completion_tokens, cached: d?.cached_tokens ?? 0,
          cacheWrite: d?.cache_write_tokens ?? 0, cost: typeof cost === "number" ? cost : undefined,
        },
      };
    }
    const delta = json.choices?.[0]?.delta;
    // The field name depends on the server
    const thinking = delta?.reasoning_content ?? delta?.reasoning;
    if (thinking) yield { type: "thinking", text: thinking };
    if (delta?.content) yield { type: "text", text: delta.content };
  }
}
