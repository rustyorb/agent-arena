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
    { signal: config.signal, fallbacks: [
        { match: /max_completion_tokens/i, apply: (b) => { b.max_completion_tokens = b.max_tokens; delete b.max_tokens; } },
        { match: /penalt/i, apply: (b) => { delete b.frequency_penalty; delete b.presence_penalty; } },
        ...dropping("stream_options", "reasoning_effort", "reasoning", "extra_body", "temperature"),
      ] }
  );

  const split = splitThoughts();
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
    if (delta?.content) yield* split.push(delta.content);
  }
  yield* split.end();
}

// Some servers leave reasoning inside the reply, wrapped in <think> or
// <thought> tags. Pull it out, whatever way the tags are cut across chunks.
function splitThoughts() {
  let pending = "";
  let closing: string | null = null; // set while inside a tag
  let started = false; // once real words have come, a tag is just text

  function* emit(text: string): Generator<ChatEvent> {
    if (!text) return;
    if (!closing && text.trim()) started = true;
    yield { type: closing ? "thinking" : "text", text };
  }

  return {
    *push(chunk: string): Generator<ChatEvent> {
      pending += chunk;
      if (!closing && !started) {
        const open = pending.match(/^\s*<(think|thinking|thought)>/);
        if (open) {
          closing = `</${open[1]}>`;
          pending = pending.slice(open[0].length);
        } else if (/^\s*(<[a-z]{0,8})?$/.test(pending)) {
          return; // could still turn into a tag
        }
      }
      if (closing) {
        const end = pending.indexOf(closing);
        if (end >= 0) {
          yield* emit(pending.slice(0, end));
          pending = pending.slice(end + closing.length).trimStart();
          closing = null;
          started = pending !== "";
        } else {
          // Hold back enough to recognise a closing tag cut in half
          const keep = Math.max(0, pending.length - closing.length);
          yield* emit(pending.slice(0, keep));
          pending = pending.slice(keep);
          return;
        }
      }
      yield* emit(pending);
      pending = "";
    },
    *end(): Generator<ChatEvent> {
      yield* emit(pending);
    },
  };
}
