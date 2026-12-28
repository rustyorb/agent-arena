// Hands MCP servers to the agent programs, which connect to them by themselves.
// Only the tools a persona may use are allowed through.
//
// Keys go along as environment variables under names of ours, never in a file.
// Their own names could be ones the programs act on. Codex only takes variables
// for headers and `env`: a key in an address or an argument ends up on its
// command line, where other programs on this computer can read it.
import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fill, fillAll, type McpServer } from "../mcp";

function hiding() {
  const env: Record<string, string> = {};
  const hide = (_name: string, value: string) => {
    const alias = `ARENA_MCP_${Object.keys(env).length + 1}`;
    env[alias] = value;
    return alias;
  };
  return { env, hide };
}

// Both programs run in the persona's own folder. Paths in the list count from
// the app's, as they do for our own connections. Codex has a setting for that.
// For Claude Code they're written out, but only what looks like a path and is
// there: a plain word can happen to be the name of a folder.
function fromHere(text: string): string {
  const path = resolve(/* turbopackIgnore: true */ process.cwd(), text);
  return /[\\/]|^\.\.?$/.test(text) && !isAbsolute(text) && existsSync(path) ? path : text;
}

// For Claude Code: the text of an --mcp-config file, and the names to allow
export function forClaude(servers: McpServer[]) {
  const { env, hide } = hiding();
  const put = (name: string, value: string) => `\${${hide(name, value)}}`;
  const mcpServers = Object.fromEntries(
    servers.map(({ name, entry: { type, command, args, env: own, url, headers } }) => [
      name,
      url
        ? { type: type === "sse" ? "sse" : "http", url: fill(url, put), headers: fillAll(headers, put) }
        : { command: fill(fromHere(command!), put), args: args?.map((a) => fill(fromHere(a), put)), env: fillAll(own, put) },
    ])
  );
  // Every server it starts gets all of its variables. Blank out what isn't theirs.
  for (const server of Object.values(mcpServers)) {
    if (!server.env) continue;
    for (const alias of Object.keys(env)) if (!JSON.stringify(server).includes(`\${${alias}}`)) server.env[alias] = "";
  }
  return {
    env,
    config: JSON.stringify({ mcpServers }),
    allowed: servers.flatMap((s) => s.tools.map((t) => `mcp__${s.name}__${t.name}`)),
  };
}

// For Codex, which takes its settings one by one, as TOML
export function forCodex(servers: McpServer[]) {
  const { env, hide } = hiding();
  const args = servers.flatMap(({ name, entry, tools }) => {
    const quote = (text: string) => {
      if (/['\r\n]/.test(text)) throw new Error(`the settings of ${name} have a ' in them, which it can't be given`);
      return `'${text}'`;
    };
    const list = (items: string[]) => `[${items.map(quote).join(",")}]`;
    const settings: Record<string, string> = {
      enabled_tools: list(tools.map((t) => t.name)),
      // Everything on that list has been allowed already, and nobody is there to ask
      default_tools_approval_mode: "'approve'",
      // Without this it starts talking before the server is there
      required: "true",
      startup_timeout_sec: "60",
    };
    if (entry.url) {
      if (entry.type === "sse") throw new Error(`it can't use ${name}, which only speaks the older sse protocol`);
      settings.url = quote(fill(entry.url));
      const headers = Object.entries(fillAll(entry.headers)).map(([key, value]) => `${quote(key)}=${quote(hide(key, value))}`);
      if (headers.length) settings.env_http_headers = `{${headers.join(",")}}`;
    } else {
      settings.command = quote(fill(entry.command!));
      settings.cwd = quote(process.cwd());
      settings.args = list((entry.args ?? []).map((a) => fill(a)));
      const own = fillAll(entry.env);
      const taken = Object.keys(own).find((key) => /^(OPENAI|CODEX)/i.test(key));
      if (taken) throw new Error(`${name} needs ${taken}, which would change how Codex itself signs in`);
      const shared = Object.keys(own).find((key) => key in env && env[key] !== own[key]);
      if (shared) throw new Error(`${name} and another server both need ${shared}, with different values, and it can only be given one`);
      Object.assign(env, own);
      if (Object.keys(own).length) settings.env_vars = list(Object.keys(own));
    }
    return Object.entries(settings).flatMap(([key, value]) => ["-c", `mcp_servers.${name}.${key}=${value}`]);
  });
  return { env, args };
}
