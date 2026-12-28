// Personas played by coding agents that are logged in on this machine. They run
// on the user's plan, through the vendor's own program. Never read or reuse the
// login those programs store: that's not allowed, and it isn't needed.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Usage } from "../pricing";
import { readsFolders } from "../providers/directory";
import type { AIProvider, ChatConfig, ChatEvent, Effort } from "../providers/types";
import { readableFolders } from "./folders";
import { findProgram, runJsonLines } from "./process";

interface Launch {
  model?: string; // unset = whatever the program defaults to
  effort: Effort;
  session?: string; // continue this one
  systemFile: string;
  settingsFile: string;
  folder?: string; // may read here, and nowhere else
}

interface Agent {
  id: string;
  name: string;
  program: string;
  signIn: string;
  models: Array<[id: string, name: string]>;
  resumes: boolean;
  inline?: boolean; // has no flag for instructions, so they go on top of the prompt
  args(launch: Launch): string[];
  env?(launch: Launch): Record<string, string>;
  read(output: AsyncIterable<any>, hasTools: boolean): AsyncGenerator<ChatEvent>;
}

const LOOK_THINGS_UP = (folder: string) =>
  `You have tools that can read the files in ${folder} (read only). When the conversation touches on something that could be in there, search it first, before you speak. Don't announce that you're going to look: look, then give your one finished reply, and say which file it came from.`;

// It used every step on looking things up and never got to its reply
class OutOfSteps extends Error {
  constructor(readonly session: string) {
    super("it ran out of steps");
  }
}

// Room to look a few things up, not to wander off
const stepsFor = (folder?: string) => (folder ? "12" : "1");
const DOLLARS_PER_TURN = "1"; // by the program's own estimate

const AGENTS: Agent[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    program: "claude",
    signIn: "claude",
    models: [["default", "Your default"], ["fable", "Fable"], ["opus", "Opus"], ["sonnet", "Sonnet"], ["haiku", "Haiku"]],
    resumes: true,
    args: ({ model, effort, session, systemFile, settingsFile, folder }) => [
      "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      // Leaves out the user's own hooks, memory, skills and MCP servers, and
      // keeps their login (--bare wouldn't)
      "--safe-mode", "--strict-mcp-config", "--setting-sources", "",
      "--system-prompt-file", systemFile, "--settings", settingsFile,
      "--effort", effort,
      "--max-turns", stepsFor(folder), "--max-budget-usd", DOLLARS_PER_TURN,
      "--tools", folder ? "Read,Glob,Grep" : "",
      ...(folder ? ["--add-dir", folder, "--permission-mode", "dontAsk"] : []),
      ...(model ? ["--model", model] : []),
      ...(session ? ["--resume", session] : []),
    ],
    read: readClaudeStream,
  },
  {
    id: "codex-cli",
    name: "Codex CLI",
    program: "codex",
    signIn: "codex login",
    models: [["default", "Its default"], ["gpt-6.3-astra", "GPT-6.3 Astra"], ["gpt-6.2-sol", "GPT-6.2 Sol"], ["gpt-6.1-terra", "GPT-6.1 Terra"], ["gpt-6-luna", "GPT-6 Luna"]],
    resumes: true,
    // Its sandbox stops writes, not reads, and on Windows Codex says itself it
    // can't be limited to a folder. So no shell, and no folder.
    args: ({ model, effort, session, systemFile }) => [
      "exec", ...(session ? ["resume", session] : ["--sandbox", "read-only"]),
      "--json", "--skip-git-repo-check", "--ignore-user-config",
      "-c", `model_instructions_file='${systemFile}'`,
      "-c", `model_reasoning_effort='${effort === "max" ? "xhigh" : effort}'`,
      "-c", "model_reasoning_summary='auto'",
      "-c", "approval_policy='never'", "-c", "web_search='disabled'",
      ...["apps", "browser_use", "computer_use", "image_generation", "memories", "plugins", "shell_tool", "unified_exec"]
        .flatMap((feature) => ["--disable", feature]),
      ...(model ? ["-m", model] : []),
      "-",
    ],
    read: readCodexStream,
  },
  {
    id: "grok-cli",
    name: "Grok CLI",
    program: "grok",
    signIn: "grok login",
    models: [["default", "Its default"], ["grok-4.6", "Grok 4.6"], ["grok-4.5", "Grok 4.5"]],
    resumes: true,
    inline: true,
    // Takes the prompt from a file and speaks Claude Code's stream format. Its
    // file tools read anything on the computer, so it gets none.
    args: ({ model, effort, session, systemFile }) => [
      "--prompt-file", systemFile.replace(/system\.md$/, "prompt.md"),
      "--output-format", "streaming-messages-json", "--include-partial-messages",
      "--max-turns", "1", "--permission-mode", "dontAsk",
      "--disable-web-search", "--no-subagents", "--no-plan",
      "--effort", effort === "max" ? "high" : effort,
      "--tools", "",
      ...(model ? ["-m", model] : []),
      ...(session ? ["--resume", session] : []),
    ],
    read: readClaudeStream,
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    program: "gemini",
    signIn: "gemini",
    models: [["default", "Its default"]],
    resumes: false,
    args: ({ model, folder }) => [
      "--output-format", "stream-json", "--approval-mode", "plan",
      ...(folder ? ["--include-directories", folder] : []),
      ...(model ? ["-m", model] : []),
    ],
    env: ({ systemFile }) => ({ GEMINI_SYSTEM_MD: systemFile }),
    read: readGeminiStream,
  },
];

// Counted, but free: it's covered by the plan
const onPlan = (input = 0, cached = 0, cacheWrite = 0, output = 0): Usage => ({ input, cached, cacheWrite, output, cost: 0 });

async function* readClaudeStream(output: AsyncIterable<any>, hasTools: boolean): AsyncGenerator<ChatEvent> {
  let aside = "";
  let replied = false;
  for await (const line of output) {
    const delta = line.type === "stream_event" ? line.event?.delta : undefined;
    if (delta?.thinking) yield { type: "thinking", text: delta.thinking };
    // With tools it talks to itself between lookups. Whether a message was
    // that or the actual reply only shows at its end.
    if (delta?.text && !hasTools) yield { type: "text", text: delta.text };
    else if (delta?.text) aside += delta.text;
    if (delta?.stop_reason && aside) {
      replied ||= delta.stop_reason !== "tool_use";
      yield delta.stop_reason === "tool_use" ? { type: "thinking", text: `${aside}\n\n` } : { type: "text", text: aside };
      aside = "";
    }
    if (line.type === "result") {
      // Out of steps still leaves what it managed to say
      if (line.is_error && line.subtype !== "error_max_turns") {
        throw new Error(line.result || line.errors?.join(" ") || "the run failed");
      }
      const u = line.usage ?? {};
      const cached = u.cache_read_input_tokens ?? 0;
      const written = u.cache_creation_input_tokens ?? 0;
      if (line.session_id) yield { type: "session", id: line.session_id };
      yield { type: "usage", usage: onPlan((u.input_tokens ?? 0) + cached + written, cached, written, u.output_tokens) };
      if (hasTools && !replied && line.subtype === "error_max_turns" && line.session_id) throw new OutOfSteps(line.session_id);
    }
  }
}

async function* readCodexStream(output: AsyncIterable<any>): AsyncGenerator<ChatEvent> {
  let trouble = ""; // it reports a dropped connection and then reconnects by itself
  let finished = false;
  for await (const line of output) {
    if (line.type === "thread.started") yield { type: "session", id: line.thread_id };
    else if (line.type === "item.completed" && line.item?.type === "reasoning" && line.item.text) yield { type: "thinking", text: `${line.item.text}\n\n` };
    else if (line.type === "item.completed" && line.item?.type === "agent_message") {
      // With tools it narrates as it goes. Only the last message is the reply.
      if (line.item.phase === "commentary") yield { type: "thinking", text: `${line.item.text}\n\n` };
      else yield { type: "text", text: line.item.text };
    } else if (line.type === "error") trouble = line.message ?? "";
    else if (line.type === "turn.completed") {
      finished = true;
      const u = line.usage ?? {};
      yield { type: "usage", usage: onPlan(u.input_tokens, u.cached_input_tokens, u.cache_write_input_tokens, u.output_tokens) };
    } else if (line.type === "turn.failed") throw new Error(line.error?.message || trouble || "the run failed");
  }
  if (!finished) throw new Error(trouble || "it stopped halfway");
}

async function* readGeminiStream(output: AsyncIterable<any>): AsyncGenerator<ChatEvent> {
  for await (const line of output) {
    if (line.type === "message" && line.role === "assistant" && line.content) yield { type: "text", text: line.content };
    if (line.type === "result") {
      if (line.status === "error") throw new Error(line.error?.message ?? "the run failed");
      yield { type: "usage", usage: onPlan(line.stats?.input_tokens, line.stats?.cached, 0, line.stats?.output_tokens) };
    }
  }
}

function createAgentProvider(agent: Agent): AIProvider {
  return {
    id: agent.id,
    name: agent.name,
    baseUrl: "",
    requiresKey: false,

    async validateKey() {
      return findProgram(agent.program) !== undefined;
    },

    async fetchModels() {
      return agent.models.map(([id, name]) => ({ id, name, provider: agent.id }));
    },

    async *chat(config: ChatConfig): AsyncGenerator<ChatEvent> {
      const program = findProgram(agent.program);
      if (!program) throw new Error(`${agent.name} isn't installed on the computer running Agent Arena.`);
      if (!/^[\w.:/@[\]-]+$/.test(config.model)) throw new Error(`${config.model} isn't a model name.`);

      const folder = config.folder ? readableFolders()[config.folder] : undefined;
      if (config.folder && !folder) throw new Error(`The folder "${config.folder}" isn't in ARENA_FOLDERS any more.`);
      if (folder && !readsFolders(agent.id)) throw new Error(`${agent.name} can't be kept inside one folder, so it doesn't get any. Set "Can read" to nothing for this persona.`);

      // An empty place of its own per persona and chat. Not inside this repo,
      // or they'd read its instructions as theirs.
      // One-off jobs, like judging, get a throwaway folder each: they can
      // overlap, and would read each other's prompts.
      const root = join(homedir(), ".agent-arena");
      mkdirSync(root, { recursive: true });
      const home = config.cacheKey ? join(root, config.cacheKey.replace(/[^\w-]/g, "_")) : mkdtempSync(join(root, "once-"));
      mkdirSync(home, { recursive: true });
      const systemFile = join(home, "system.md");
      const settingsFile = join(home, "settings.json");
      const system = config.messages.find((m) => m.role === "system")?.content ?? "";
      writeFileSync(systemFile, folder ? `${system}\n\n${LOOK_THINGS_UP(folder)}` : system);
      writeFileSync(settingsFile, JSON.stringify({
        showThinkingSummaries: true,
        permissions: { blockReadsOutsideWorkingDirectories: true },
      }));

      const session = agent.resumes ? config.session?.id : undefined;
      const say = (messages: string) => [messages, config.instruction].filter(Boolean).join("\n\n");

      const run = async function* (resume?: string, wrapUp = false) {
        const text = wrapUp ? "That's enough looking. Give your finished reply now." : say(resume ? config.session!.sinceLast : transcript(config));
        const input = agent.inline && !resume ? `${system}\n\n${text}` : text;
        writeFileSync(join(home, "prompt.md"), input);
        const launch: Launch = {
          model: config.model === "default" ? undefined : config.model,
          effort: config.effort ?? "low",
          session: resume, systemFile, settingsFile, folder: wrapUp ? undefined : folder,
        };
        yield* agent.read(
          runJsonLines({
            program, args: agent.args(launch), env: agent.env?.(launch), input,
            cwd: home, signal: config.signal,
          }),
          folder !== undefined && !wrapUp
        );
      };

      let spoke = false;
      try {
        for await (const event of run(session)) {
          spoke ||= event.type === "text";
          yield event;
        }
      } catch (error) {
        config.signal?.throwIfAborted();
        if (error instanceof OutOfSteps) yield* run(error.session, true);
        // The program may have cleaned that session up. Start over with the
        // whole conversation.
        else if (session && !spoke) yield* run();
        else {
          const reason = (error as Error).message;
          const hint = /log ?in|sign|auth|credential/i.test(reason) ? ` Run "${agent.signIn}" in a terminal there.` : "";
          throw new Error(`${agent.name}: ${reason.slice(0, 300)}${hint}`);
        }
      } finally {
        if (!config.cacheKey) rmSync(home, { recursive: true, force: true, maxRetries: 3 });
      }
    },
  };
}

// Agents take one prompt, not a list of messages
const transcript = ({ messages }: ChatConfig) =>
  messages
    .filter((m) => m.role !== "system")
    .map((m) => (m.role === "assistant" ? `You said: ${m.content}` : m.content))
    .join("\n\n");

export const agentProviders: Record<string, AIProvider> = Object.fromEntries(
  AGENTS.map((agent) => [agent.id, createAgentProvider(agent)])
);
