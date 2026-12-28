import type { Usage } from "../pricing";
import type { McpServer } from "../mcp";
import type { Toolbox } from "../tools";
import type { ModelFacts } from "./listing";

export interface Model {
  id: string;
  name: string;
  provider: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// How hard a model thinks before it speaks. `low` means as little as the model
// allows; for local models that's not at all.
export const EFFORTS = ["low", "medium", "high", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const toEffort = (value: unknown): Effort =>
  EFFORTS.includes(value as Effort) ? (value as Effort) : "low";

export interface ChatConfig {
  model: string;
  messages: ChatMessage[];
  // This turn's stage direction. Goes at the end of the final user message, but
  // travels separately: it's gone from that message next turn, so a prompt
  // cache has to stop just before it.
  instruction?: string;
  effort?: Effort;
  cacheKey?: string; // same for every turn that shares a prompt prefix
  contextTokens?: number; // room to ask a local server for
  thinkingLimit?: number; // it's cut off after this many tokens of thinking, so no need to ask for more
  temperature?: number;
  maxTokens?: number;
  // For agent personas: the session to pick up again and what was said since
  // they last spoke, and a folder they may read
  session?: { id: string; sinceLast: string };
  folder?: string;
  // Anti-repetition sampling penalties (0-2). Applied by OpenAI-compatible
  // providers and Ollama; ignored where unsupported (Anthropic, OpenAI, X.AI,
  // OpenClaw).
  frequencyPenalty?: number;
  presencePenalty?: number;
  webSearch?: boolean; // may use the vendor's own web search before answering
  toolbox?: Toolbox; // tools our server runs for it
  servers?: McpServer[]; // MCP servers for agent personas, which connect to them by themselves
  format?: { name: string; schema: object }; // answer with JSON of this shape. Use askForJson(), which checks it
  signal?: AbortSignal;
}

// A page a reply leans on. `quote` is the passage, where the vendor gives one.
export interface Source {
  url: string;
  title: string;
  quote?: string;
}

// Something looked up on the way to a reply: a web search, or an MCP tool call
export interface Lookup {
  id: string;
  kind: "web" | "tool";
  name: string; // "web", or the server and tool
  query?: string;
  status: "running" | "done" | "failed";
  note?: string; // why it failed
}

export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "usage"; usage: Usage }
  | { type: "session"; id: string }
  | { type: "source"; source: Source; seen?: boolean } // seen: looked at, and only a source if the reply links to it
  | { type: "lookup"; lookup: Lookup } // sent again, with the same id, when its status changes
  | { type: "aside" } // the text so far was said on the way to a lookup, and isn't the reply
  | { type: "stop"; reason: StopReason };

// Why it stopped: it was finished, ran out of tokens, declined to answer, or
// couldn't keep to the format
export type StopReason = "end" | "length" | "refusal" | "schema";

export interface AIProvider {
  name: string;
  id: string;
  baseUrl: string;
  requiresKey: boolean;

  validateKey(key: string): Promise<boolean>;
  fetchModels(key?: string): Promise<Model[]>;
  // Price and context size, for vendors that publish them
  facts?(model: string, key?: string): Promise<ModelFacts>;
  chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent, void, unknown>;
}

// For callers that only want the words
export async function collectText(stream: AsyncIterable<ChatEvent>): Promise<string> {
  let text = "";
  for await (const event of stream) {
    if (event.type === "text") text += event.text;
  }
  return text;
}
