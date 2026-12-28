// The Responses API, spoken by OpenAI, X.AI and OpenClaw.
import { parseArgs, Talk } from "../tools";
import { responsesFormat, steppingDown } from "./format";
import { Fallback, noWebSearch, postJson, readJsonStream, splitSystem, withInstruction } from "./http";
import { ChatConfig, ChatEvent, ChatMessage } from "./types";

export async function* streamResponses(
  name: string,
  url: string,
  headers: Record<string, string>,
  config: ChatConfig,
  extra: Record<string, unknown>,
  { fallbacks = [], cacheBreakpoints = false, search }: {
    fallbacks?: Fallback[];
    cacheBreakpoints?: boolean;
    search?: { tool: object; extra?: Record<string, unknown> }; // how to ask this vendor for its web search
  } = {}
): AsyncGenerator<ChatEvent> {
  const { system, rest } = splitSystem(cacheBreakpoints ? config.messages : withInstruction(config));
  const searches = config.webSearch && search;
  const { toolbox } = config;

  const body: Record<string, any> = {
    model: config.model,
    ...(cacheBreakpoints
      ? cachedInput(system, rest, config.instruction)
      : {
          ...(system && { instructions: system }),
          input: rest.map((m) => ({ type: "message", role: m.role, content: m.content })),
        }),
    ...responsesFormat(config.format),
    stream: true,
    ...extra,
    ...(searches && searches.extra),
    ...((searches || toolbox) && {
      tools: [
        ...(searches ? [searches.tool] : []),
        // Without `strict: false` OpenAI rewrites the schemas
        ...(toolbox?.tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.schema, strict: false })) ?? []),
      ],
    }),
  };
  const without: Fallback = {
    match: /web.?search/i,
    apply: (b) => {
      for (const key of Object.keys(searches ? searches.extra ?? {} : {})) delete b[key];
      b.tools = b.tools.filter((t: any) => t.type === "function");
      if (!b.tools.length) delete b.tools;
    },
  };

  const reply = new Reply(name);
  let final = false; // some go on asking when they can't have any more
  for (let step = 1; ; step++) {
    const res = await postJson(name, url, headers, body, {
      signal: config.signal,
      fallbacks: step > 1 ? [] : [
        ...steppingDown(
          (b) => { if (b.text) b.text.format = { type: "json_object" }; },
          (b) => { delete b.text; }
        ),
        ...(searches ? [without] : []),
        ...fallbacks,
      ],
    });
    if (step === 1 && searches && !body.tools?.includes(searches.tool)) yield noWebSearch;

    const output = yield* reply.read(res);
    const calls = output.filter((item) => item.type === "function_call");
    if (!calls.length || !toolbox || final) return;
    yield* reply.talk.interrupt();
    const { results, last } = yield* toolbox.run(calls.map((c) => ({ name: c.name, args: parseArgs(c.arguments ?? "") })), step, config.signal);
    // Its own output goes back whole, thinking included
    body.input = [...body.input, ...output, ...calls.map((c, i) => ({ type: "function_call_output", call_id: c.call_id, output: results[i].text }))];
    final = last;
    if (last) body.tool_choice = "none";
  }
}

// Reads one answer after another into the same reply
class Reply {
  private summaries = 0;
  readonly talk = new Talk();

  constructor(private vendor: string) {}

  // Comes back with everything the model put out, or nothing if it was cut off
  async *read(res: Response): AsyncGenerator<ChatEvent, any[]> {
    const commentary = new Set<string>(); // ids of messages that are notes to itself
    let searches = 0;
    let refused = false;
    for await (const json of readJsonStream(res)) {
      switch (json.type) {
        case "response.output_text.delta":
          if (!json.delta) break;
          if (commentary.has(json.item_id)) yield { type: "thinking", text: json.delta };
          else {
            this.talk.said += json.delta;
            yield { type: "text", text: json.delta };
          }
          break;
        case "response.refusal.delta":
          refused = true;
          break;
        case "response.reasoning_summary_part.added":
          if (this.summaries++) yield { type: "thinking", text: "\n\n" };
          break;
        case "response.reasoning_summary_text.delta":
        case "response.reasoning_text.delta":
          if (json.delta) yield { type: "thinking", text: json.delta };
          break;
        case "response.output_item.added":
          if (json.item?.phase === "commentary") commentary.add(json.item.id);
          if (json.item?.type === "web_search_call") {
            yield* this.talk.interrupt();
            yield { type: "lookup", lookup: { id: json.item.id, kind: "web", name: "web", status: "running" } };
          }
          break;
        case "response.output_item.done":
          if (json.item?.type === "web_search_call") {
            const { id, action = {}, status } = json.item;
            if (action.type === "search") searches++;
            const query = action.query || action.queries?.join(", ") || action.url || undefined;
            yield {
              type: "lookup",
              lookup: { id, kind: "web", name: "web", query, ...(status === "failed" ? { status, note: "The search failed." } : { status: "done" }) },
            };
            for (const { url } of [...(action.sources ?? []), ...(action.url ? [action] : [])]) {
              if (url) yield { type: "source", source: { url, title: "" }, seen: true };
            }
          } else if (json.item?.type === "message") {
            for (const note of (json.item.content ?? []).flatMap((part: any) => part.annotations ?? [])) {
              if (note.type !== "url_citation" || !note.url) continue;
              // X.AI has nothing but a number for a title
              yield { type: "source", source: { url: note.url, title: /^\d*$/.test(note.title ?? "") ? "" : note.title } };
              this.talk.cited = true;
            }
            if (commentary.has(json.item.id)) yield { type: "thinking", text: "\n\n" };
          }
          break;
        case "response.incomplete": // hit the output token limit: keep what was said
        case "response.completed": {
          const why = json.response?.incomplete_details?.reason;
          refused ||= why === "content_filter";
          yield { type: "stop", reason: refused ? "refusal" : why === "max_output_tokens" ? "length" : "end" };
          const u = json.response?.usage;
          if (u) {
            const d = u.input_tokens_details;
            yield {
              type: "usage",
              usage: {
                input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: d?.cached_tokens ?? 0, cacheWrite: d?.cache_write_tokens ?? 0,
                searches: json.response.tool_usage?.web_search?.num_requests ?? searches,
                // X.AI says what it charged, searches included
                ...(typeof u.cost_in_usd_ticks === "number" && { cost: u.cost_in_usd_ticks / 1e10 }),
              },
            };
          }
          return json.type === "response.completed" ? json.response?.output ?? [] : [];
        }
        case "error":
        case "response.failed": {
          const error = json.response?.error ?? json.error ?? json;
          throw new Error(`${this.vendor} error: ${error?.message || "the request failed"}`);
        }
      }
    }
    return [];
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
