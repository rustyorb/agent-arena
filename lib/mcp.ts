// MCP servers personas may use: notes, files, whatever has a server for it.
//
// They're listed in a file on this computer, mcp.json or wherever ARENA_MCP
// points, and personas pick them by name. The app answers to anyone on the
// network, so a command or an address typed into the page must never get here.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client, SSEClientTransport, StreamableHTTPClientTransport, type Tool as McpTool } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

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

// Read again each time, so changes count from the next turn
export function mcpServers(): { servers: Record<string, McpEntry>; problem?: string } {
  const file = process.env.ARENA_MCP || join(/* turbopackIgnore: true */ process.cwd(), "mcp.json");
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

  const connection: Connection = { entry: JSON.stringify(entry), close, ready: undefined! };
  client.onclose = () => close();
  connection.ready = open().catch((error) => {
    close();
    if (errors) console.error(`MCP server ${name}:`, errors.trim());
    throw error;
  });
  connection.ready.catch(() => {}); // whoever asked hears about it, if they're still there
  return connection;
}

// Gets a server ready for a turn, connecting if need be
export async function openServer(name: string, signal?: AbortSignal): Promise<McpServer> {
  const { servers, problem } = mcpServers();
  const entry = servers[name];
  if (!entry) throw new Error(problem ?? "it isn't in the list of servers any more");

  const all = connections();
  if (all.get(name) && all.get(name)!.entry !== JSON.stringify(entry)) all.get(name)!.close();
  if (!all.has(name)) all.set(name, connect(name, entry));
  const connection = all.get(name)!;
  const keepOpen = () => {
    clearTimeout(connection.idle);
    connection.idle = setTimeout(() => connection.close(), IDLE);
    connection.idle.unref();
  };
  keepOpen();
  signal?.throwIfAborted();
  const { client, tools } = await Promise.race([connection.ready, aborted(signal)]);

  return {
    name,
    entry,
    tools: tools.filter((t) => (entry.allow ? entry.allow.includes(t.name) : t.annotations?.readOnlyHint === true)),
    instructions: client.getInstructions()?.trim().slice(0, 2000) || undefined,
    async call(tool, args, signal) {
      keepOpen();
      const result = await client.callTool({ name: tool, arguments: args }, { signal, timeout: CONNECT_WITHIN });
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
