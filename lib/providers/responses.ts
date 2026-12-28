// The Responses API, spoken by OpenAI, X.AI and OpenClaw.
import { Fallback, postJson, readJsonStream, splitSystem, withInstruction } from "./http";
import { ChatConfig, ChatEvent, ChatMessage } from "./types";

export async function* streamResponses(
  name: string,
  url: string,
  headers: Record<string, string>,
  config: ChatConfig,
  extra: Record<string, unknown>,
  { fallbacks = [], cacheBreakpoints = false }: { fallbacks?: Fallback[]; cacheBreakpoints?: boolean } = {}
): AsyncGenerator<ChatEvent> {
  const { system, rest } = splitSystem(cacheBreakpoints ? config.messages : withInstruction(config));

  const res = await postJson(
    name,
    url,
    headers,
    {
      model: config.model,
      ...(cacheBreakpoints
        ? cachedInput(system, rest, config.instruction)
        : {
            ...(system && { instructions: system }),
            input: rest.map((m) => ({ type: "message", role: m.role, content: m.content })),
          }),
      stream: true,
      ...extra,
    },
    { signal: config.signal, fallbacks }
  );

  let summaryParts = 0;
  for await (const json of readJsonStream(res)) {
    switch (json.type) {
      case "response.output_text.delta":
        if (json.delta) yield { type: "text", text: json.delta };
        break;
      case "response.reasoning_summary_part.added":
        if (summaryParts++) yield { type: "thinking", text: "\n\n" };
        break;
      case "response.reasoning_summary_text.delta":
      case "response.reasoning_text.delta":
        if (json.delta) yield { type: "thinking", text: json.delta };
        break;
      case "response.incomplete": // hit the output token limit: keep what was said
      case "response.completed": {
        const u = json.response?.usage;
        if (u) {
          const d = u.input_tokens_details;
          yield {
            type: "usage",
            usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: d?.cached_tokens ?? 0, cacheWrite: d?.cache_write_tokens ?? 0 },
          };
        }
        return;
      }
      case "error":
      case "response.failed": {
        const error = json.response?.error ?? json.error ?? json;
        throw new Error(`${name} error: ${error?.message || "the request failed"}`);
      }
    }
  }
}

// GPT-5.6 and later cache up to marked points. Mark the end of the history, so
// the instruction after it doesn't spoil the match. Only marks in the request
// itself are looked up, so where the history ended on the speaker's last turn,
// one user message back, needs its mark again. The persona goes in as a
// developer message because top-level `instructions` are never cached.
function cachedInput(system: string | undefined, rest: ChatMessage[], instruction?: string) {
  const text = (value: string, mark = false) => ({
    type: "input_text",
    text: value,
    ...(mark && { prompt_cache_breakpoint: { mode: "explicit" } }),
  });
  const marked = rest.flatMap((m, i) => (m.role === "user" ? [i] : [])).slice(-2);
  return {
    prompt_cache_options: { mode: "explicit" },
    input: [
      ...(system ? [{ type: "message", role: "developer", content: [text(system)] }] : []),
      ...rest.map((m, i) =>
        marked.includes(i)
          ? { type: "message", role: m.role, content: [text(m.content, true), ...(instruction && i === rest.length - 1 ? [text(instruction)] : [])] }
          : { type: "message", role: m.role, content: m.content }
      ),
    ],
  };
}
