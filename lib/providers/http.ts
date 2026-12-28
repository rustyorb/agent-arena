// Request and stream plumbing shared by the providers.
import { ChatConfig, ChatEvent, ChatMessage, Effort } from "./types";

// Thinking tokens count against the output cap, so a 1024-token persona can
// spend everything thinking and say nothing. Always at least doubles the ask,
// so the empty-turn retry (which passes a bigger maxTokens) still gets a
// bigger budget here.
const THINKING_FLOOR: Record<Effort, number> = { low: 4096, medium: 8192, high: 16384, max: 32768 };

export function thinkingTokenBudget({ maxTokens, effort = "low" }: Pick<ChatConfig, "maxTokens" | "effort">): number {
  return Math.max(THINKING_FLOOR[effort], (maxTokens ?? 1024) * 2);
}

// Tokens to keep free for a reply, and to ask for. A model that thinks (told
// to, or because it always does) gets the bigger budget. Never more than half
// the window: on a small local one the thinking would push out the whole chat.
export function replyBudget(
  config: Pick<ChatConfig, "maxTokens" | "effort" | "thinkingLimit"> & { reasons?: boolean },
  window = Infinity
): number {
  const thinks = config.reasons || (config.effort ?? "low") !== "low";
  const words = config.maxTokens ?? 1024;
  // The limit is kept by estimate, so leave some slack
  const thinking = config.thinkingLimit ? words + config.thinkingLimit * 1.5 : thinkingTokenBudget(config);
  return Math.floor(Math.min(thinks ? thinking : words, window / 2));
}

export function splitSystem(messages: ChatMessage[]) {
  return {
    system: messages.find((m) => m.role === "system")?.content,
    rest: messages.filter((m) => m.role !== "system"),
  };
}

// For APIs without explicit cache breakpoints: the instruction simply joins the
// final user message, where it only ever changes the tail of the prompt.
export function withInstruction({ messages, instruction }: ChatConfig): ChatMessage[] {
  if (!instruction) return messages;
  const last = messages[messages.length - 1];
  return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${instruction}` }];
}

// Worth another go by itself: the vendor is busy, or the network blinked
export const passing = (message: string) => /\b(429|5\d\d)\b|overloaded|rate.?limit|fetch failed|timed? ?out|ECONN|terminated/i.test(message);

// A parameter some models refuse: how to spot that in the error, and how to
// send the request without it.
export interface Fallback {
  match: RegExp;
  apply(body: Record<string, any>): void;
}

// Said out loud, or a persona that was meant to look things up would seem to
// have done it
export const noWebSearch: ChatEvent = {
  type: "lookup",
  lookup: { id: "no-web", kind: "web", name: "web", status: "failed", note: "This model can't search the web." },
};
export const noTools: ChatEvent = {
  type: "lookup",
  lookup: { id: "no-tools", kind: "tool", name: "tools", status: "failed", note: "This model can't use tools, so it can't look anything up." },
};

export const dropping = (...keys: string[]): Fallback[] =>
  keys.map((key) => ({
    match: new RegExp(key, "i"),
    apply: (body) => {
      delete body[key];
    },
  }));

// POSTs a JSON body. When the API answers 400 (or 422) and names something a fallback
// covers, applies that fallback (once) and tries again. That changes `body`
// itself, so whoever sends it again with more in it doesn't start over. Requests
// after the first go without fallbacks: their errors can be about something else
// with the same name, and thinking must not change halfway through a turn.
export async function postJson(
  providerName: string,
  url: string,
  headers: Record<string, string>,
  body: Record<string, any>,
  { signal, fallbacks = [] }: { signal?: AbortSignal; fallbacks?: Fallback[] } = {}
): Promise<Response> {
  const unused = [...fallbacks];

  while (true) {
    const before = JSON.stringify(body);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: before,
      signal,
    });
    if (res.ok) return res;

    const error = await readError(res);
    let changed = false;
    while ((res.status === 400 || res.status === 422) && !changed) {
      const i = unused.findIndex((f) => f.match.test(error));
      if (i < 0) break;
      unused.splice(i, 1)[0].apply(body);
      changed = JSON.stringify(body) !== before;
    }
    if (!changed) throw new Error(`${providerName} error: ${res.status}${error ? ` ${error}` : ""}`);
  }
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    // Google wraps its errors in a list
    const { error, issues } = [JSON.parse(text)].flat()[0];
    // Venice only says what's wrong in here
    const reasons = Array.isArray(issues) ? issues.map((i: any) => i.message).filter(Boolean).join(". ") : "";
    if (typeof error === "string") return [error, reasons].filter(Boolean).join(": ");
    const message = error?.message ?? text.slice(0, 300);
    // OpenAI names the culprit in `param`, not always in the message
    return error?.param && !message.includes(error.param) ? `${message} (${error.param})` : message;
  } catch {
    return text.slice(0, 300);
  }
}

// Yields the JSON payload of each server-sent event, or of each line for
// newline-delimited JSON.
export async function* readJsonStream(res: Response, format: "sse" | "lines" = "sse"): AsyncGenerator<any> {
  if (!res.body) throw new Error("No response body");
  const decoder = new TextDecoder();
  let buffer = "";

  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      const data = format === "sse" ? (line.startsWith("data:") ? line.slice(5).trim() : "") : line.trim();
      if (!data) continue;
      if (data === "[DONE]") return;
      try {
        yield JSON.parse(data);
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
      }
    }
  }
}
