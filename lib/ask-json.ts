// Has a model answer with JSON of a given shape, and doesn't take its word for
// it: vendors differ in how strictly they hold a model to a schema.
import type { Usage } from "@/lib/pricing";
import type { AIProvider, ChatConfig, StopReason } from "@/lib/providers";
import { ABOUT_FORMAT } from "@/lib/providers/format";
import { passing } from "@/lib/providers/http";
import { speak } from "@/lib/speak";

const RETRY_AFTER = 5000;

// Shapes every vendor accepts: all fields required, nothing extra
export const object = (properties: Record<string, object>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
export const oneOf = (...values: string[]) => ({ type: "string", enum: values });
export const text = (description?: string) => ({ type: "string", ...(description && { description }) });

// It cost something all the same
export class NoAnswer extends Error {
  constructor(message: string, readonly usage: Usage[]) {
    super(message);
  }
}

type Question = ChatConfig & { format: NonNullable<ChatConfig["format"]> };

// `check` turns the parsed JSON into the value wanted, or throws saying what's
// wrong with it. The model gets to hear that, once.
export async function askForJson<T>(
  provider: AIProvider, question: Question, apiKey: string | undefined, check: (answer: any) => T, localThinking?: number
): Promise<{ value: T; usage: Usage[] }> {
  const usage: Usage[] = [];
  const used = new Set<string>();
  const firstTime = (what: string) => !used.has(what) && used.add(what);
  let ask: ChatConfig = question;

  while (true) {
    let answer = "";
    let stop: StopReason = "end";
    try {
      for await (const event of speak(provider, ask, apiKey, localThinking)) {
        if (event.type === "text") answer += event.text;
        else if (event.type === "aside") answer = "";
        else if (event.type === "usage") usage.push(event.usage);
        else if (event.type === "stop") stop = event.reason;
      }
    } catch (error) {
      const { message } = error as Error;
      if (!question.signal?.aborted) {
        if (ask.format && ABOUT_FORMAT.test(message)) {
          ask = { ...ask, format: undefined };
          continue;
        }
        if (passing(message) && firstTime("wait")) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER));
          continue;
        }
      }
      throw new NoAnswer(message, usage);
    }
    if (stop === "refusal") throw new NoAnswer("the model declined to answer", usage);

    try {
      return { value: check(readJson(answer)), usage };
    } catch (error) {
      const complaint = (error as Error).message;
      if (stop === "length" && firstTime("longer")) {
        ask = { ...ask, maxTokens: (ask.maxTokens ?? 1024) * 2 };
      } else if (stop === "schema" && firstTime("again")) {
        // It lost the shape halfway. What came out is no use to repair.
      } else if (answer.trim() && firstTime("repair")) {
        ask = {
          ...ask,
          messages: [
            ...question.messages,
            { role: "assistant", content: answer },
            { role: "user", content: `That can't be used: ${complaint}. Answer again with only the corrected JSON object.` },
          ],
        };
      } else {
        throw new NoAnswer(`the model's answer made no sense (${complaint})`, usage);
      }
    }
  }
}

// The whole reply, or else the first complete object in it
export function readJson(reply: string): any {
  try {
    const whole = JSON.parse(reply);
    if (whole && typeof whole === "object" && !Array.isArray(whole)) return whole;
  } catch {}

  for (let start = reply.indexOf("{"); start >= 0; ) {
    const end = closingBrace(reply, start);
    if (end < 0) break;
    try {
      return JSON.parse(reply.slice(start, end + 1));
    } catch {}
    start = reply.indexOf("{", end);
  }
  throw new Error("there is no complete JSON object in it");
}

function closingBrace(s: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < s.length; i++) {
    if (quoted) {
      if (s[i] === "\\") i++;
      else if (s[i] === '"') quoted = false;
    } else if (s[i] === '"') quoted = true;
    else if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

// For writing a `check`. Capitals don't count: some models change them.
export function pick<T extends string>(value: unknown, options: readonly T[], field: string): T {
  const found = options.find((option) => option.toLowerCase() === String(value).toLowerCase());
  if (found === undefined) throw new Error(`"${field}" has to be one of: ${options.join(", ")}`);
  return found;
}

export function words(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`"${field}" has to be text`);
  return value.trim();
}

export function someWords(value: unknown, field: string): string {
  const said = words(value, field);
  if (!said) throw new Error(`"${field}" can't be empty`);
  return said;
}
