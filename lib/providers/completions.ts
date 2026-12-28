// OpenAI-style Chat Completions, spoken by OpenRouter, LM Studio and every
// custom provider.
import type { Usage } from "../pricing";
import { parseArgs } from "../tools";
import { completionsFormat, steppingDown } from "./format";
import { dropping, Fallback, noTools, noWebSearch, postJson, readJsonStream, replyBudget, withInstruction } from "./http";
import type { ModelFacts } from "./listing";
import { ChatConfig, ChatEvent, StopReason } from "./types";

export async function* streamCompletions(
  name: string,
  baseUrl: string,
  headers: Record<string, string>,
  config: ChatConfig,
  extra: Record<string, unknown> = {},
  { facts = {}, fallbacks = [], serverTools = [], dropsTools }: {
    facts?: ModelFacts;
    fallbacks?: Fallback[];
    serverTools?: object[]; // the vendor's own web search
    dropsTools?: boolean; // for the last step, instead of forbidding them
  } = {}
): AsyncGenerator<ChatEvent> {
  const budget = replyBudget({ ...config, reasons: facts.reasons }, config.contextTokens ?? facts.context);
  const { toolbox } = config;
  const tools = [
    ...(config.webSearch ? serverTools : []),
    ...(toolbox?.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) ?? []),
  ];
  const isSearch = (tool: object) => serverTools.includes(tool);
  const noSearch = (b: Record<string, any>) => {
    b.tools = b.tools?.filter((t: object) => !isSearch(t));
    if (!b.tools?.length) delete b.tools;
  };
  const able = facts.tools !== false;
  const body: Record<string, any> = {
    model: config.model,
    messages: withInstruction(config),
    temperature: config.temperature ?? 0.7,
    max_tokens: Math.min(budget, facts.maxOutput ?? Infinity),
    ...(config.frequencyPenalty ? { frequency_penalty: config.frequencyPenalty } : {}),
    ...(config.presencePenalty ? { presence_penalty: config.presencePenalty } : {}),
    stream: true,
    stream_options: { include_usage: true },
    ...completionsFormat(config.format, facts.structured),
    ...extra,
    ...(able && tools.length && { tools }),
  };

  let final = false; // some go on asking when they can't have any more
  for (let step = 1; ; step++) {
    const res = await postJson(name, `${baseUrl}/chat/completions`, headers, body, {
      signal: config.signal,
      fallbacks: step > 1 ? [] : [
        ...steppingDown(
          (b) => { if (b.response_format) b.response_format = { type: "json_object" }; },
          (b) => { delete b.response_format; }
        ),
        ...(config.webSearch ? [{ match: /web.?search/i, apply: noSearch }] : []),
        ...(body.tools ? [{ match: NO_TOOLS, apply: (b: any) => { delete b.tools; } }] : []),
        ...fallbacks,
        { match: /max_completion_tokens/i, apply: (b) => { b.max_completion_tokens = b.max_tokens; delete b.max_tokens; } },
        // The room for thinking is more than this model may write
        {
          match: /max_(completion_)?tokens|maximum context/i,
          apply: (b) => { b["max_tokens" in b ? "max_tokens" : "max_completion_tokens"] = Math.min(budget, config.maxTokens ?? 1024); },
        },
        { match: /penalt/i, apply: (b) => { delete b.frequency_penalty; delete b.presence_penalty; } },
        ...dropping("stream_options", "reasoning_effort", "reasoning", "extra_body", "temperature"),
      ],
    });
    if (step === 1 && tools.length && !body.tools) yield noTools;
    else if (step === 1 && config.webSearch && !body.tools.some(isSearch)) yield noWebSearch;

    const { message, calls } = yield* readAnswer(name, res);
    if (!calls.length || !toolbox || final) return;
    if (message.content?.trim()) yield { type: "aside" };

    const { results, last } = yield* toolbox.run(calls.map((c) => ({ name: c.function.name, args: parseArgs(c.function.arguments) })), step, config.signal);
    body.messages = [...body.messages, message, ...calls.map((c, i) => ({ role: "tool", tool_call_id: c.id, content: results[i].text }))];
    final = last;
    if (last) {
      // LM Studio only stops asking when there's nothing to ask with
      if (dropsTools) delete body.tools;
      else body.tool_choice = "none";
    }
  }
}

// How servers say a model, or the server itself, isn't set up for them
export const NO_TOOLS = /(tool|function).{0,60}(not |un)support|(not |n't )support.{0,40}(tool|function)|enable-auto-tool-choice/i;

// Streams one answer. Comes back with it the way it has to be sent back, and
// the tools it asks for.
async function* readAnswer(name: string, res: Response): AsyncGenerator<ChatEvent, { message: any; calls: any[] }> {
  const split = splitThoughts();
  let usage: Usage | undefined;
  let said = "";
  let reasoning = "";
  const details: any[] = [];
  const calls: any[] = [];
  const saying = function* (events: Iterable<ChatEvent>) {
    for (const event of events) {
      if (event.type === "text") said += event.text;
      yield event;
    }
  };

  let stop: StopReason | undefined;
  for await (const json of readJsonStream(res)) {
    if (json.error) throw new Error(`${name} error: ${json.error.message ?? json.error}`);
    if (json.usage) {
      // Google sends a running total with every chunk, so only the last counts
      const { prompt_tokens = 0, completion_tokens = 0, prompt_tokens_details: d, cache_creation_input_tokens, cost } = json.usage;
      usage = {
        input: prompt_tokens, output: completion_tokens, cached: d?.cached_tokens ?? 0,
        cacheWrite: d?.cache_write_tokens ?? cache_creation_input_tokens ?? 0, cost: typeof cost === "number" ? cost : undefined,
      };
      // OpenRouter searches out of sight, and says so only here
      if (json.usage.server_tool_use_details?.web_search_requests) yield { type: "lookup", lookup: { id: `web-${json.id}`, kind: "web", name: "web", status: "done" } };
    }
    const choice = json.choices?.[0];
    const delta = choice?.delta;
    const finish = choice?.finish_reason;
    if (finish) stop ??= /length/.test(finish) ? "length" : finish === "content_filter" ? "refusal" : "end";
    if (delta?.refusal) stop = "refusal";
    // The field name depends on the server
    const thinking = delta?.reasoning_content ?? delta?.reasoning;
    if (thinking) yield { type: "thinking", text: thinking };
    if (delta?.reasoning_content) reasoning += delta.reasoning_content;
    for (const detail of delta?.reasoning_details ?? []) addDetail(details, detail);
    if (Array.isArray(delta?.content)) {
      // Mistral, while a model is thinking. One list can hold both kinds.
      for (const part of delta.content) {
        const thought = part.type === "thinking" && part.thinking?.map((t: any) => t.text ?? "").join("");
        if (thought) yield { type: "thinking", text: thought };
        if (part.type === "text" && part.text) yield* saying(split.push(part.text));
      }
    } else if (delta?.content) yield* saying(split.push(delta.content));
    for (const note of delta?.annotations ?? choice?.message?.annotations ?? []) {
      const page = note.url_citation;
      if (page?.url && !note.uncited) yield { type: "source", source: { url: page.url, title: page.title ?? "", quote: page.content?.slice(0, 300) } };
    }
    for (const part of delta?.tool_calls ?? []) addCall(calls, part);
  }
  yield* saying(split.end());
  if (stop) yield { type: "stop", reason: stop };
  if (usage) yield { type: "usage", usage };

  // The vendor's own tools aren't ours to run
  const ours = calls.filter((c) => !c.function.name.startsWith("openrouter:")).map(({ index: _, ...c }) => c);
  const message = {
    role: "assistant", content: said || null, tool_calls: ours,
    ...(reasoning && { reasoning_content: reasoning }),
    ...(details.length && { reasoning_details: details }),
  };
  return { message, calls: ours };
}

// Calls come in pieces. Google leaves out the index and sends each one whole;
// it also hides a signature in there that has to go back, so nothing is dropped.
function addCall(calls: any[], part: any) {
  const known = part.index !== undefined ? calls.find((c) => c.index === part.index) : part.id ? undefined : calls[calls.length - 1];
  if (known) {
    known.function.name ||= part.function?.name ?? "";
    known.function.arguments += part.function?.arguments ?? "";
  } else {
    calls.push({
      type: "function", ...part, id: part.id || `call_${calls.length}`,
      function: { name: part.function?.name ?? "", arguments: part.function?.arguments ?? "" },
    });
  }
}

// OpenRouter's record of the thinking, which some models refuse to go on without
function addDetail(details: any[], part: any) {
  const last = details[details.length - 1];
  const field = part.type === "reasoning.text" ? "text" : part.type === "reasoning.summary" ? "summary" : undefined;
  if (!field || last?.type !== part.type) return void details.push({ ...part });
  last[field] = (last[field] ?? "") + (part[field] ?? "");
  if (part.signature) last.signature = part.signature;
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
