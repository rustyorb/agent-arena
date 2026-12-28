// Lets a model look things up before it answers. Every API words this
// differently, so the back and forth is in the providers. What a tool is, and
// how much of it one turn gets, is here.
import type { ChatEvent, Lookup, Source } from "./providers/types";

export interface Tool {
  name: string; // what the model calls it
  description: string;
  schema: Record<string, unknown>;
  kind: Lookup["kind"];
  label: string; // what people see
  // Throws when it doesn't work out. The model gets to read why.
  run(args: Record<string, unknown>, signal: AbortSignal): Promise<string>;
}

export interface ToolCall {
  name: string;
  args?: Record<string, unknown>; // missing when they couldn't be read
}

const STEPS = 8; // requests per reply, the last of them without tools
const CALLS = 20;
const LONGEST_RESULT = 20_000; // characters
const PATIENCE = 60_000;
const ENOUGH = "That was the last lookup. Give your finished reply now, with what you have.";

export const parseArgs = (json: string): ToolCall["args"] => {
  try {
    const args = json.trim() ? JSON.parse(json) : {};
    return typeof args === "object" && args && !Array.isArray(args) ? args : undefined;
  } catch {}
};

// Keeps track of what's being said, to tell a reply from talk on the way to a
// lookup
export class Talk {
  said = "";
  cited = false;

  // Call when a lookup starts. What was said before it isn't the reply, unless
  // it already rests on something found.
  *interrupt(): Generator<ChatEvent> {
    if (this.said.trim()) yield this.cited ? { type: "text", text: "\n\n" } : { type: "aside" };
    this.said = "";
    this.cited = false;
  }
}

// What a call is about, short enough to show
export const gist = (args?: Record<string, unknown>) =>
  Object.values(args ?? {}).filter((v) => typeof v === "string" || typeof v === "number").join(", ").slice(0, 200) || undefined;

export class Toolbox {
  readonly pages: Source[] = []; // search results, which the model knows by number
  readonly notes: string[] = []; // everything found, in case the reply has to be asked for again
  private calls = 0;

  constructor(readonly tools: Tool[], private room: number) {} // room is in characters

  // Runs what a model asked for in one go. Comes back with one result per call,
  // in order, and whether that was the last time it could ask.
  async *run(calls: ToolCall[], step: number, signal?: AbortSignal): AsyncGenerator<ChatEvent, { results: Array<{ text: string; failed: boolean }>; last: boolean }> {
    const jobs = calls.map((call) => {
      const tool = this.tools.find((t) => t.name === call.name);
      const lookup: Lookup = { id: `call-${++this.calls}`, kind: tool?.kind ?? "tool", name: tool?.label ?? call.name, query: gist(call.args), status: "running" };
      return { call, tool, lookup, allowed: this.calls <= CALLS };
    });
    for (const { lookup } of jobs) yield { type: "lookup", lookup };

    const results = await Promise.all(jobs.map(async ({ call, tool, allowed }) => {
      try {
        if (!allowed) throw new Error("That's too many lookups for one reply.");
        if (!tool) throw new Error(`There is no tool called ${call.name}.`);
        if (!call.args) throw new Error("Those arguments weren't valid JSON.");
        const patience = AbortSignal.timeout(PATIENCE);
        const text = await tool.run(call.args, signal ? AbortSignal.any([signal, patience]) : patience);
        return { text: this.fit(text), failed: false };
      } catch (error) {
        return { text: this.fit((error as Error).message || "It failed."), failed: true };
      }
    }));
    signal?.throwIfAborted();

    for (const [i, { lookup }] of jobs.entries()) {
      const { text, failed } = results[i];
      this.notes.push(`${lookup.name}${lookup.query ? ` (${lookup.query})` : ""}:\n${text}`);
      yield { type: "lookup", lookup: { ...lookup, status: failed ? "failed" : "done", ...(failed && { note: text.slice(0, 200) }) } };
    }
    const last = step >= STEPS - 1 || this.calls >= CALLS || this.room <= 0;
    if (last) results[results.length - 1].text += `\n\n[${ENOUGH}]`;
    return { results, last };
  }

  // Cuts a result to what there's room for
  private fit(text: string) {
    const most = Math.max(0, Math.min(LONGEST_RESULT, this.room));
    const kept = text.length > most ? `${text.slice(0, most)}\n[The rest is cut off]` : text;
    this.room -= kept.length;
    return kept;
  }
}
