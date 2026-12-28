import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const WINDOWS = process.platform === "win32";

export function findProgram(name: string): string | undefined {
  const folders = [...(process.env.PATH ?? "").split(delimiter), join(homedir(), ".local", "bin")];
  const endings = WINDOWS ? [".exe", ".cmd", ".bat"] : [""];
  for (const folder of folders) {
    for (const ending of endings) {
      const file = join(folder, name + ending);
      if (folder && existsSync(file)) return file;
    }
  }
}

// These agents must run on the user's own login. A key in the environment would
// quietly take over and bill it, and a parent agent's variables confuse them.
// The other vendors' keys are none of their business either.
function agentEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const keep = new Set(["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_GIT_BASH_PATH", "CODEX_HOME", "GROK_HOME"]);
  for (const name of Object.keys(env)) {
    if (/^(CLAUDE|ANTHROPIC|OPENAI|CODEX|XAI|GROK|GEMINI|GOOGLE)|API_?KEY|TOKEN|SECRET|PASSWORD/i.test(name) && !keep.has(name)) delete env[name];
  }
  return env;
}

export interface ProgramRun {
  program: string; // from findProgram
  args: string[]; // never free text: on Windows some of these go through cmd.exe
  input: string;
  cwd: string;
  env?: Record<string, string>;
  signal?: AbortSignal;
}

const LONGEST_TURN = 10 * 60 * 1000;

// Runs a program and yields each JSON line it prints. Throws with the end of
// its error output if it fails.
export async function* runJsonLines({ program, args, input, cwd, env, signal }: ProgramRun): AsyncGenerator<any> {
  signal?.throwIfAborted();
  const shim = /\.(cmd|bat)$/i.test(program);
  const child = shim
    ? spawn("cmd.exe", ["/d", "/s", "/c", `"${[program, ...args].map((a) => `"${a}"`).join(" ")}"`], {
        cwd, env: { ...agentEnv(), ...env }, windowsHide: true, windowsVerbatimArguments: true,
      })
    : spawn(program, args, { cwd, env: { ...agentEnv(), ...env }, windowsHide: true });

  const stop = () => {
    // Agents start helpers of their own, and Windows doesn't take them along
    if (WINDOWS && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else child.kill("SIGTERM");
  };
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, LONGEST_TURN);

  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (d: string) => { errors = (errors + d).slice(-2000); });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  exit.catch(() => {}); // handled below, after the output is read
  child.stdin.on("error", () => {}); // it may quit before reading everything
  child.stdin.end(input);

  try {
    let buffer = "";
    for await (const chunk of child.stdout.setEncoding("utf8")) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        try {
          yield JSON.parse(line);
        } catch {} // progress notes mixed into the output
      }
    }
    try {
      yield JSON.parse(buffer);
    } catch {}
    const code = await exit;
    signal?.throwIfAborted();
    if (code !== 0) throw new Error(errors.trim().split("\n").slice(-3).join(" ") || `it stopped with code ${code}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    if (child.exitCode === null) stop();
  }
}
