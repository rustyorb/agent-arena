// The local models worth having, from Ollama's registry and LM Studio's catalog
// on 2026-12-28. Always exact tags: a bare name can pull something far bigger
// (qwen3.6 alone is the 35B). Safe to import in the browser.
import { fit, type LocalModel, type LocalServer, type LocalServerId } from "@/lib/local-models";

export interface LineupModel {
  name: string;
  context: number;
  ollama: { tag: string; also?: string; gb: number; needs: string; vision?: true; macs?: true };
  lmstudio: { id: string; gb: number; vision?: true };
}

const K128 = 131_072, K256 = 262_144, M1 = 1_048_576;

const model = (
  name: string, context: number,
  [tag, gb, needs, vision, also]: [string, number, string, boolean, string?],
  [id, lmGb, lmVision = vision]: [string, number, boolean?]
): LineupModel => ({
  name, context,
  ollama: { tag, also, gb, needs, vision: vision || undefined },
  lmstudio: { id, gb: lmGb, vision: lmVision || undefined },
});

// Best first. That's also the order one gets picked in, among those that fit.
// `also` is another tag for the very same file.
export const LINEUP: LineupModel[] = [
  model("Qwen 3.8 27B", K256, ["qwen3.8:27b", 17.74, "0.32.12", true, "qwen3.8:latest"], ["qwen/qwen3.8-27b", 17.74]),
  model("Gemma 4 26B", K256, ["gemma4:26b-a4b-it-qat", 15.63, "0.30.5", true], ["google/gemma-4-26b-a4b-qat", 15.63]),
  model("gpt-oss 20B", K128, ["gpt-oss:20b", 13.79, "0.30.0", false, "gpt-oss:latest"], ["openai/gpt-oss-20b", 12.11]),
  model("Qwen 3.6 27B", K256, ["qwen3.6:27b", 17.77, "0.30.0", true], ["qwen/qwen3.6-27b", 17.48]),
  model("Gemma 4 12B", K256, ["gemma4:12b", 8.02, "0.30.9", true], ["google/gemma-4-12b", 7.56]),
  model("Qwen 3.5 27B", K256, ["qwen3.5:27b", 17.48, "0.30.0", true], ["qwen/qwen3.5-27b", 17.47]),
  model("Qwen 3.5 9B", K256, ["qwen3.5:9b", 6.55, "0.30.0", true, "qwen3.5:latest"], ["qwen/qwen3.5-9b", 6.55]),
  model("Nemotron 3.5 Bolt E4B", K128, ["nemotron-3.5-bolt:e4b", 7.91, "0.40.10", true], ["nvidia/nemotron-3.5-bolt-e4b", 6.18, false]),
  model("Gemma 4 E4B", K128, ["gemma4:e4b", 6.58, "0.30.9", true, "gemma4:latest"], ["google/gemma-4-e4b", 6.33]),
  // Ollama brought it to Macs with "PC support will follow", and no release
  // since has said it did
  {
    name: "Inkling 2 Mini", context: M1,
    ollama: { tag: "inkling-2-mini", also: "inkling-2-mini:latest", gb: 19.02, needs: "0.40.18", vision: true, macs: true },
    lmstudio: { id: "thinkingmachines/inkling-2-mini", gb: 18.12, vision: true },
  },
  model("Gemma 4 31B", K256, ["gemma4:31b-it-qat", 18.85, "0.30.5", true], ["google/gemma-4-31b-qat", 18.85]),
  model("Qwen 3.6 35B", K256, ["qwen3.6:35b", 22.62, "0.30.0", true, "qwen3.6:latest"], ["qwen/qwen3.6-35b-a3b", 22.07]),
  model("Qwen 3.5 35B", K256, ["qwen3.5:35b", 22.07, "0.30.0", true], ["qwen/qwen3.5-35b-a3b", 22.07]),
  model("Nemotron 3.5 Bolt 74B", K256, ["nemotron-3.5-bolt:latest", 24.75, "0.40.5", true], ["nvidia/nemotron-3.5-bolt-74b-a9b", 23.75]),
  model("Nemotron 3.5 Lightning 30B", M1, ["nemotron-3.5-lightning:30b", 25.43, "0.32.9", false], ["nvidia/nemotron-3.5-lightning", 24.52]),
  model("gpt-oss 120B", K128, ["gpt-oss:120b", 65.37, "0.30.0", false], ["openai/gpt-oss-120b", 63.4]),
  model("Nemotron 3.5 Super 120B", M1, ["nemotron-3.5-super:120b", 90.15, "0.40.5", true], ["nvidia/nemotron-3.5-super-vl", 71.83]),
];

export const command = (server: LocalServerId, { ollama, lmstudio }: LineupModel) =>
  server === "ollama" ? `ollama pull ${ollama.tag}` : `lms get ${lmstudio.id}`;

// LM Studio's older list leaves the publisher off
export const isIn = (server: LocalServerId, entry: LineupModel, { id }: LocalModel) =>
  server === "ollama"
    ? id === entry.ollama.tag || id === entry.ollama.also
    : [entry.lmstudio.id, entry.lmstudio.id.split("/")[1]].includes(id.split("@")[0]);

const parts = (version: string) => version.split("-")[0].split(".").map(Number);

export function olderThan(version: string | undefined, needs: string): boolean {
  const have = parts(version ?? "");
  // Builds from source call themselves 0.0.0
  if (have.some(Number.isNaN) || have.every((n) => n === 0)) return false;
  const want = parts(needs);
  const i = want.findIndex((n, at) => n !== (have[at] ?? 0));
  return i >= 0 && (have[i] ?? 0) < want[i];
}

export const tooOld = (server: LocalServerId, entry: LineupModel, { version }: LocalServer) =>
  server === "ollama" && olderThan(version, entry.ollama.needs);

// What to get first: the best one that fits and that this server can run
export function suggest(server: LocalServer): LineupModel {
  const fits = LINEUP.filter((e) => fit(e.ollama.gb * 1e9, server.graphicsBytes) === "yes");
  // Not knowing the graphics memory, something small is the safe answer
  const good = fits.length ? fits : LINEUP.filter((e) => e.ollama.gb < 7);
  return good.find((e) => !tooOld("ollama", e, server)) ?? good[0];
}
