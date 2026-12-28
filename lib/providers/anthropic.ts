import { parseArgs, Talk } from "../tools";
import { steppingDown } from "./format";
import { Fallback, noWebSearch, postJson, readJsonStream, splitSystem, thinkingTokenBudget } from "./http";
import { AIProvider, Model, ChatConfig, ChatEvent, StopReason } from "./types";

// Used only when GET /models can't be reached (or there's no key yet)
const FALLBACK_MODELS = [
  { id: "claude-opus-5-6", name: "Claude Opus 5.6" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
].map((m): Model => ({ ...m, provider: "anthropic" }));

const STOPPED: Record<string, StopReason> = {
  max_tokens: "length",
  model_context_window_exceeded: "length",
  refusal: "refusal",
  schema_enforcement_failed: "schema",
};

const authHeaders = (key: string) => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
});

export const anthropic: AIProvider = {
  name: "Anthropic",
  id: "anthropic",
  baseUrl: "https://api.anthropic.com/v1",
  requiresKey: true,

  async validateKey(key: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/models`, { headers: authHeaders(key) });
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(key?: string): Promise<Model[]> {
    if (!key) return FALLBACK_MODELS;
    try {
      const res = await fetch(`${this.baseUrl}/models?limit=1000`, { headers: authHeaders(key) });
      if (!res.ok) return FALLBACK_MODELS;
      const data = await res.json();
      return (data.data || []).map((m: any) => ({
        id: m.id,
        name: m.display_name || m.id,
        provider: "anthropic",
      }));
    } catch {
      return FALLBACK_MODELS;
    }
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    if (!apiKey) throw new Error("API key required");
    const { system, rest } = splitSystem(config.messages);

    // Current models think by default and reject sampling params, so no
    // temperature here.
    const tools = [
      ...(config.webSearch ? [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }] : []),
      ...(config.toolbox?.tools.map(({ name, description, schema }) => ({ name, description, input_schema: schema })) ?? []),
    ];
    const body: Record<string, any> = {
      model: config.model,
      max_tokens: thinkingTokenBudget(config),
      thinking: { type: "adaptive", display: "summarized" },
      output_config: {
        effort: config.effort ?? "low",
        ...(config.format && { format: { type: "json_schema", schema: config.format.schema } }),
      },
      ...(system && { system }),
      messages: rest.map((m, i) => ({
        role: m.role,
        content:
          config.instruction && i === rest.length - 1
            ? [
                // Everything up to here comes back unchanged next turn
                { type: "text", text: m.content, cache_control: { type: "ephemeral" } },
                { type: "text", text: config.instruction },
              ]
            : m.content,
      })),
      // With tools the prompt is sent again and again within one turn, a bit
      // longer each time. This keeps the mark at its end.
      ...(tools.length && { tools, cache_control: { type: "ephemeral" } }),
      stream: true,
    };
    const fallbacks: Fallback[] = [
      ...steppingDown((b) => { delete b.output_config?.format; }),
      {
        match: /web.?search/i,
        apply: (b) => {
          b.tools = b.tools?.filter((t: any) => t.name !== "web_search");
          if (!b.tools?.length) { delete b.tools; delete b.cache_control; }
        },
      },
      // Models that can't go this high
      { match: /effort.*(max|xhigh)|(max|xhigh).*effort/i, apply: (b) => { b.output_config.effort = "high"; } },
      // Haiku 4.5 has no effort levels, and thinks to a token budget instead
      { match: /output_config|effort/i, apply: (b) => {
        delete b.output_config?.effort;
        if (!b.output_config?.format) delete b.output_config;
      } },
      {
        match: /thinking/i,
        apply: (b) => {
          if ((config.effort ?? "low") === "low") delete b.thinking;
          else b.thinking = { type: "enabled", budget_tokens: Math.floor(b.max_tokens / 2) };
        },
      },
    ];

    const reply = new Reply();
    let pauses = 0;
    let final = false; // some go on asking when they can't have any more
    for (let step = 1; ; step++) {
      const res = await postJson(this.name, `${this.baseUrl}/messages`, authHeaders(apiKey), body, {
        signal: config.signal,
        fallbacks: step === 1 ? fallbacks : [],
      });
      if (step === 1 && config.webSearch && !body.tools?.some((t: any) => t.name === "web_search")) yield noWebSearch;

      const { blocks, stop } = yield* reply.read(res);
      // An empty text block isn't accepted back. Everything else has to go back
      // exactly as it came.
      const said = { role: "assistant", content: blocks.filter((b) => b.type !== "text" || b.text) };
      if (stop === "pause_turn" && pauses++ < 3) {
        body.messages = [...body.messages, said];
        continue;
      }
      const calls = blocks.filter((b) => b.type === "tool_use");
      if (stop !== "tool_use" || !calls.length || !config.toolbox || final) return;

      const { results, last } = yield* config.toolbox.run(calls.map((b) => ({ name: b.name, args: b.args })), step, config.signal);
      for (const call of calls) delete call.args;
      body.messages = [...body.messages, said, {
        role: "user",
        content: calls.map((b, i) => ({
          type: "tool_result", tool_use_id: b.id, content: results[i].text, ...(results[i].failed && { is_error: true }),
        })),
      }];
      final = last;
      if (last) body.tool_choice = { type: "none" };
    }
  },
};

// Reads one answer after another into the same reply
class Reply {
  private thoughts = 0;
  private talk = new Talk();
  private pages: string[] = [];
  private queries: Record<string, string | undefined> = {}; // by lookup id

  async *read(res: Response): AsyncGenerator<ChatEvent, { blocks: any[]; stop?: string }> {
    const blocks: any[] = []; // as they have to be sent back
    const usage = { input: 0, output: 0, cached: 0, cacheWrite: 0, searches: 0 };
    let stop: string | undefined;
    let held = ""; // space at the end of a block, which belongs after its citation

    const count = (u: any) => {
      if (!u) return;
      // The first count is without what a search brought in, and later ones
      // don't always repeat every number
      const fresh = u.input_tokens ?? usage.input - usage.cached - usage.cacheWrite;
      usage.cached = u.cache_read_input_tokens ?? usage.cached;
      usage.cacheWrite = u.cache_creation_input_tokens ?? usage.cacheWrite;
      usage.input = fresh + usage.cached + usage.cacheWrite;
      usage.output = u.output_tokens ?? usage.output;
      usage.searches = u.server_tool_use?.web_search_requests ?? usage.searches;
    };

    for await (const json of readJsonStream(res)) {
      const block = blocks[json.index];
      switch (json.type) {
        case "message_start":
          count(json.message.usage);
          break;
        case "message_delta":
          count(json.usage);
          stop = json.delta?.stop_reason ?? stop;
          if (stop) yield { type: "stop", reason: STOPPED[stop] ?? "end" };
          break;
        case "message_stop":
          yield { type: "usage", usage };
          break;
        case "error":
          throw new Error(`Anthropic error: ${json.error?.message}`);

        case "content_block_start": {
          const start = (blocks[json.index] = { ...json.content_block });
          if (start.type === "thinking" && this.thoughts++) yield { type: "thinking", text: "\n\n" };
          if (start.type === "server_tool_use" || start.type === "tool_use") {
            start.json = "";
            yield* this.talk.interrupt();
          }
          if (start.type === "web_search_tool_result") {
            const worked = Array.isArray(start.content);
            yield {
              type: "lookup",
              lookup: {
                id: start.tool_use_id, kind: "web", name: "web", query: this.queries[start.tool_use_id], status: worked ? "done" : "failed",
                ...(!worked && { note: `The search failed: ${start.content?.error_code ?? "no reason given"}` }),
              },
            };
            for (const page of worked ? start.content : []) yield { type: "source", source: { url: page.url, title: page.title ?? "" }, seen: true };
          }
          break;
        }
        case "content_block_delta": {
          const { delta } = json;
          if (delta.type === "thinking_delta") {
            block.thinking += delta.thinking;
            if (delta.thinking) yield { type: "thinking", text: delta.thinking };
          } else if (delta.type === "signature_delta") block.signature = delta.signature;
          else if (delta.type === "input_json_delta") block.json += delta.partial_json;
          else if (delta.type === "citations_delta") {
            block.citations = [...(block.citations ?? []), delta.citation];
            if (delta.citation.url) yield { type: "source", source: { url: delta.citation.url, title: delta.citation.title ?? "", quote: delta.citation.cited_text } };
          } else if (delta.text) {
            block.text += delta.text;
            const text = held + delta.text;
            held = text.slice(text.trimEnd().length);
            if (text.trim()) yield { type: "text", text: text.trimEnd() };
            this.talk.said += delta.text;
          }
          break;
        }
        case "content_block_stop":
          if (block?.type === "text") {
            // Citations come beside the text here. Put them in it, the way the
            // other vendors do.
            for (const url of new Set<string>((block.citations ?? []).flatMap((c: any) => c.url ?? []))) {
              if (!this.pages.includes(url)) this.pages.push(url);
              yield { type: "text", text: ` [[${this.pages.indexOf(url) + 1}]](${url})` };
              this.talk.cited = true;
            }
            if (held) yield { type: "text", text: held };
            held = "";
          } else if (block?.json !== undefined) {
            const args = parseArgs(block.json);
            delete block.json;
            block.input = args ?? {};
            if (block.type === "tool_use") block.args = args;
            else {
              const query = (this.queries[block.id] = args?.query as string | undefined);
              yield { type: "lookup", lookup: { id: block.id, kind: "web", name: "web", query, status: "running" } };
            }
          }
      }
    }
    return { blocks, stop };
  }
}
