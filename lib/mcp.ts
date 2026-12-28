// MCP servers personas may use: notes, files, whatever has a server for it.
//
// They're listed in a file on this computer, mcp.json or wherever ARENA_MCP
// points, and personas pick them by name. The app answers to anyone on the
// network, so a command or an address typed into the page must never get here.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Client, ProtocolError, SdkError, SdkErrorCode, SdkHttpError, SSEClientTransport, StreamableHTTPClientTransport, type Tool as McpTool,
} from "@modelcontextprotocol/client";
import { DEFAULT_INHERITED_ENV_VARS, StdioClientTransport } from "@modelcontextprotocol/client/stdio";

// The shape Claude uses, plus `allow`
export interface McpEntry {
  type?: string; // "http" or "sse", for one with a url
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  allow?: string[]; // the tools to offer. Without it: those the server marks as read-only
}

export interface McpServer {
  name: string;
  entry: McpEntry;
  tools: McpTool[];
  instructions?: string;
  call(tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<string>;
}

const listFile = () => process.env.ARENA_MCP || join(/* turbopackIgnore: true */ process.cwd(), "mcp.json");

// Read again each time, so changes count without a restart
export function mcpServers(): { servers: Record<string, McpEntry>; problem?: string } {
  const file = listFile();
  if (!existsSync(file)) return { servers: {} };
  try {
    const all = Object.entries<McpEntry>(JSON.parse(readFileSync(file, "utf8")).mcpServers ?? {});
    // The name becomes part of every tool's name, where little else is allowed
    const good = all.filter(([name]) => /^[a-z\d]+([-_][a-z\d]+)*$/i.test(name) && name.length <= 30);
    const bad = all.filter((entry) => !good.includes(entry)).map(([name]) => name);
    return {
      servers: Object.fromEntries(good),
      problem: bad.length ? `Left out ${bad.join(", ")}: names can only have letters, digits and single dashes.` : undefined,
    };
  } catch {
    return { servers: {}, problem: "The list of servers can't be read. Check it for a missing comma or bracket." };
  }
}

// The variables the list refers to, other than the ones every program gets. Read
// as plain text, so they're known even when there's a mistake in it. In capitals:
// to Windows it's all the same.
export function listedVariables(): string[] {
  const text = existsSync(listFile()) ? readFileSync(listFile(), "utf8") : "";
  return [...text.matchAll(/\$\{(\w+)\}/g)].map((m) => m[1].toUpperCase()).filter((name) => !DEFAULT_INHERITED_ENV_VARS.includes(name));
}

// Fills in ${NAME} from the environment, so keys can stay in .env
export function fill(text: string, put = (_name: string, value: string) => value): string {
  return text.replace(/\$\{(\w+)\}/g, (_, name) => {
    const value = process.env[name];
    if (value === undefined) throw new Error(`${name} isn't set in .env`);
    return put(name, value);
  });
}

export const fillAll = (values: Record<string, string> = {}, put?: (name: string, value: string) => string) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fill(value, put)]));

interface Connection {
  entry: string;
  ready: Promise<{ client: Client; tools: McpTool[] }>;
  close(now?: boolean): void; // `now` when there's no time to wait for anything
  letGo(): void; // the next one to ask gets a new connection
  idle?: NodeJS.Timeout;
}

// On globalThis because Next bundles each route separately
const store = globalThis as unknown as { arenaMcp?: Map<string, Connection> };
const CONNECT_WITHIN = 60_000; // npx may have to download it first
const IDLE = 5 * 60_000;
const WINDOWS = process.platform === "win32";

function connections(): Map<string, Connection> {
  if (store.arenaMcp) return store.arenaMcp;
  process.once("exit", () => store.arenaMcp?.forEach((c) => c.close(true)));
  return (store.arenaMcp = new Map());
}

function connect(name: string, entry: McpEntry): Connection {
  const client = new Client({ name: "agent-arena", version: "0.1.0" });
  let pid: number | null = null;
  let errors = "";
  let closed = false;

  const forget = () => {
    if (connections().get(name) === connection) connections().delete(name);
    clearTimeout(connection.idle);
  };
  const close = (now = false) => {
    if (closed) return;
    closed = true;
    forget();
    // Behind npx is a second process, and Windows doesn't take it along
    if (WINDOWS && pid) (now ? spawnSync : spawn)("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    client.close().catch(() => {});
  };
  const letGo = () => {
    forget();
    // Somebody else may still be waiting for an answer on this one
    setTimeout(close, CONNECT_WITHIN).unref();
  };
  const open = async () => {
    if (entry.url) {
      const url = new URL(fill(entry.url));
      const requestInit = { headers: fillAll(entry.headers) };
      await client.connect(
        entry.type === "sse" ? new SSEClientTransport(url, { requestInit }) : new StreamableHTTPClientTransport(url, { requestInit }),
        { timeout: CONNECT_WITHIN }
      );
    } else if (entry.command) {
      // It gets a short list of harmless variables plus these, so none of the
      // keys in our own environment
      const transport = new StdioClientTransport({
        command: fill(entry.command), args: entry.args?.map((a) => fill(a)), env: fillAll(entry.env), stderr: "pipe",
      });
      transport.stderr?.on("data", (d) => { errors = (errors + d).slice(-1000); });
      const connecting = client.connect(transport, { timeout: CONNECT_WITHIN });
      pid = transport.pid;
      await connecting;
      pid = transport.pid;
    } else throw new Error("it needs a command or a url");
    const { tools } = await client.listTools();
    return { client, tools: tools.sort((a, b) => a.name.localeCompare(b.name)) };
  };

  const connection: Connection = { entry: JSON.stringify(entry), close, letGo, ready: undefined! };
  client.onclose = () => close();
  connection.ready = open().catch((error) => {
    close();
    if (errors) console.error(`MCP server ${name}:`, errors.trim());
    throw error;
  });
  connection.ready.catch(() => {}); // whoever asked hears about it, if they're still there
  return connection;
}

// These names end up in the settings of other programs, where a quote or a comma
// means something. Servers are asked to keep them this plain anyway.
const PLAIN_NAME = /^[\w./-]{1,128}$/;

// Finds the connection to a server, or makes one
async function reach(name: string, signal?: AbortSignal) {
  const { servers, problem } = mcpServers();
  const entry = servers[name];
  if (!entry) throw new Error(problem ?? "it isn't in the list of servers any more");

  const all = connections();
  if (all.get(name) && all.get(name)!.entry !== JSON.stringify(entry)) all.get(name)!.close();
  if (!all.has(name)) all.set(name, connect(name, entry));
  const connection = all.get(name)!;
  clearTimeout(connection.idle);
  connection.idle = setTimeout(() => connection.close(), IDLE);
  connection.idle.unref();
  signal?.throwIfAborted();
  const { client, tools } = await Promise.race([connection.ready, aborted(signal)]);
  const offered = tools.filter((t) => PLAIN_NAME.test(t.name) && (entry.allow ? entry.allow.includes(t.name) : t.annotations?.readOnlyHint === true));
  return { entry, connection, client, tools: offered };
}

// Whether a call failed before it got to the tool. A server that has restarted
// doesn't know our session any more.
function neverRan(error: unknown): boolean {
  if (SdkError.isInstance(error) && error.code === SdkErrorCode.NotConnected) return true;
  const { message } = error as Error;
  // Over sse the status is only in the words
  const status = SdkHttpError.isInstance(error) ? error.status : Number(message.match(/\(HTTP (\d+)\)/)?.[1]);
  return status === 404 || (status === 400 && /session|not initialized/i.test(message));
}

// Looks the connection up again for each call: it may have closed since the turn
// began, or the server may have restarted
async function ask(name: string, tool: string, args: Record<string, unknown>, signal: AbortSignal, again = true) {
  const { entry, connection, client, tools } = await reach(name, signal);
  if (!tools.some((t) => t.name === tool)) throw new Error("That tool isn't there any more.");
  try {
    return await client.callTool({ name: tool, arguments: args }, { signal, timeout: CONNECT_WITHIN });
  } catch (error) {
    if (signal.aborted) throw error;
    const answered = ProtocolError.isInstance(error) || (SdkError.isInstance(error) && error.code === SdkErrorCode.RequestTimeout);
    if (entry.url && !answered) connection.letGo();
    // `allow` may list tools that change things, so nothing runs twice
    if (!again || !neverRan(error)) throw error;
  }
  return ask(name, tool, args, signal, false);
}

// Gets a server ready for a turn, connecting if need be
export async function openServer(name: string, signal?: AbortSignal): Promise<McpServer> {
  const { entry, client, tools } = await reach(name, signal);
  return {
    name,
    entry,
    tools,
    instructions: client.getInstructions()?.trim().slice(0, 2000) || undefined,
    async call(tool, args, signal) {
      const result = await ask(name, tool, args, signal);
      const text = wordsOf(result);
      if (result.isError) throw new Error(text || "The tool failed.");
      return text || "It came back empty.";
    },
  };
}

const aborted = (signal?: AbortSignal) =>
  new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));

function wordsOf(result: { content?: any[]; structuredContent?: unknown }): string {
  const parts = (result.content ?? []).map((part) => {
    if (part.type === "text") return part.text;
    if (part.type === "resource") return part.resource.text ?? `(${part.resource.uri}, which isn't text)`;
    if (part.type === "resource_link") return `${part.title ?? part.name}: ${part.uri}`;
    return `(${part.type}, which can't be shown here)`;
  });
  return parts.join("\n") || (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
}
