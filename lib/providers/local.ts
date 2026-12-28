// Asks Ollama and LM Studio what they have and what it can do.
import { graphicsBytesAt } from "@/lib/graphics";
import { alwaysThinks, LocalModel, LocalServer, LocalServerId } from "@/lib/local-models";
import type { ModelFacts } from "./listing";
import type { Effort } from "./types";

async function ask(url: string, body?: object): Promise<any> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

// Answers are kept for a moment: a turn needs them twice, and what's loaded
// changes. A failure isn't kept.
const kept = new Map<string, { until: number; answer: Promise<any> }>();
function keep<T>(key: string, seconds: number, get: () => Promise<T>): Promise<T> {
  const have = kept.get(key);
  if (have && have.until > Date.now()) return have.answer;
  const answer = get();
  kept.set(key, { until: Date.now() + seconds * 1000, answer });
  answer.catch(() => kept.delete(key));
  return answer;
}

// What each effort would like, best first, in the words these servers use.
// false is off, and true is on without saying how much.
const WANT: Record<Effort, Array<boolean | string>> = {
  low: [false, "none", "minimal", "low"],
  medium: ["medium", true, "low"],
  high: ["high", "xhigh", true, "medium"],
  max: ["max", "xhigh", "high", true],
};

// undefined: nothing it takes comes close, so leave it at its own default
export const thinkFor = (effort: Effort, thinks: Array<boolean | string>) => WANT[effort].find((value) => thinks.includes(value));

// --- Ollama

// From /api/show. Its "context_length" is the most a model could take, not what
// it gets: as num_ctx, 256K of it would push the model out of graphics memory.
function ollamaFacts(show: any): ModelFacts {
  const arch: string | undefined = show.model_info?.["general.architecture"] ?? show.details?.family;
  const can: string[] | undefined = show.capabilities;
  // Newer versions list what `think` takes. Before 0.34.3 it was levels for
  // gpt-oss, whatever name it goes by, and on or off for the rest.
  const thinks =
    (show.thinking?.values?.length ? show.thinking.values : undefined) ??
    (can && (!can.includes("thinking") ? [false] : /^gpt-?oss$/.test(arch ?? "") ? ["low", "medium", "high"] : [false, true]));
  return {
    maxContext: show.model_info?.[`${arch}.context_length`],
    thinks,
    reasons: alwaysThinks(thinks),
    tools: can?.includes("tools"),
    vision: can?.includes("vision"),
  };
}

const showOllama = (base: string, model: string) => keep(`${base} ${model}`, 60, () => ask(`${base}/api/show`, { model }));

export const askOllama = async (base: string, model: string): Promise<ModelFacts> => {
  try {
    return ollamaFacts(await showOllama(base, model));
  } catch {
    return {};
  }
};

export async function ollamaModels(base: string): Promise<LocalModel[]> {
  const [{ models = [] }, running] = await Promise.all([ask(`${base}/api/tags`), ask(`${base}/api/ps`).catch(() => ({}))]);
  return Promise.all(
    models.map(async (m: any): Promise<LocalModel> => {
      const loaded = running.models?.find((r: any) => r.name === m.name);
      const show = m.remote_host ? null : await showOllama(base, m.name).catch(() => null);
      const can: string[] | undefined = show?.capabilities ?? m.capabilities;
      return {
        ...(show && ollamaFacts(show)),
        id: m.name,
        name: m.name,
        chats: !can || can.includes("completion"),
        remote: m.remote_host ? true : undefined,
        sizeBytes: m.remote_host ? undefined : m.size,
        loaded: running.models && Boolean(loaded),
        spills: loaded && loaded.size_vram < loaded.size ? true : undefined,
      };
    })
  );
}

// --- LM Studio

// Its own list is one level up from the OpenAI-style address, and says more.
// /api/v1 needs LM Studio 0.4; /api/v0 is what came before.
const native = (base: string) => base.replace(/\/v1$/, "");

const listLmStudio = (base: string) =>
  keep(base, 5, async (): Promise<LocalModel[]> => {
    const root = native(base);
    // Both at once, so an address where nobody answers is only waited for once
    const [now, before] = await Promise.all(["v1", "v0"].map((v) => ask(`${root}/api/${v}/models`).catch(() => null)));
    if (Array.isArray(now?.models)) return now.models.map(fromV1);
    if (Array.isArray(before?.data)) return before.data.map(fromV0);
    throw new Error("No LM Studio there");
  });

const fromV1 = (m: any): LocalModel => {
  const options: string[] | undefined = m.capabilities?.reasoning?.allowed_options;
  const thinks = options?.map((o) => (o === "off" ? false : o === "on" ? true : o));
  const instance = m.loaded_instances?.[0];
  return {
    id: m.key,
    name: m.display_name || m.key,
    chats: m.type === "llm",
    context: instance?.config?.context_length, // can't be changed from here
    maxContext: m.max_context_length,
    thinks,
    reasons: alwaysThinks(thinks),
    tools: m.capabilities?.trained_for_tool_use,
    vision: m.capabilities?.vision,
    sizeBytes: m.size_bytes,
    loaded: Boolean(instance),
  };
};

const fromV0 = (m: any): LocalModel => ({
  id: m.id,
  name: m.id,
  chats: m.type === "llm" || m.type === "vlm",
  context: m.loaded_context_length,
  maxContext: m.max_context_length,
  tools: m.capabilities?.includes("tool_use"),
  vision: m.type === "vlm" || undefined,
  loaded: m.state === "loaded",
});

export const lmStudioModels = (base: string) => listLmStudio(base);

export const askLmStudio = async (base: string, model: string): Promise<ModelFacts> => {
  try {
    return (await listLmStudio(base)).find((m) => m.id === model) ?? {};
  } catch {
    return {};
  }
};

// --- Both, for the pages

export async function lookAt(id: LocalServerId, base: string): Promise<LocalServer> {
  try {
    const [models, version, graphicsBytes] = await Promise.all([
      id === "ollama" ? ollamaModels(base) : lmStudioModels(base),
      id === "ollama" ? ask(`${base}/api/version`).then((v) => v.version, () => undefined) : undefined,
      graphicsBytesAt(base),
    ]);
    return { up: true, version, graphicsBytes, models };
  } catch {
    return { up: false, models: [] };
  }
}
