// Embedding models turn a sentence into numbers, so that sentences meaning the
// same end up close together. Local ones only: they're small, and free.
import { SAME_TOPIC } from "@/lib/calibration";
import { prisma } from "@/lib/db";
import { resolveProvider } from "@/lib/providers";
import { postJson } from "@/lib/providers/http";
import { likeness } from "@/lib/sentences";

type Urls = Record<string, string>;

const HOSTS = ["ollama", "lmstudio"] as const;
const LOADING = 180_000; // a cold start can take over a minute
const AT_ONCE = 64;

const split = (id: string) => [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)];
const root = (host: string, urls: Urls) => resolveProvider(host, urls[host])!.baseUrl.replace(/\/v1$/, "");

const get = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(2500) })).json();

// Some models want to be told what the text is for
const prefixFor = (model: string) =>
  /nomic-embed/i.test(model) ? "search_document: " : /embeddinggemma/i.test(model) ? "task: sentence similarity | query: " : "";

// The embedding models to choose from, as "provider/model"
export async function listEmbedders(urls: Urls): Promise<string[]> {
  const ollama = async () => {
    const { models = [] } = await get(`${root("ollama", urls)}/api/tags`);
    const likely = models.filter((m: any) => /embed|bge|minilm/i.test(m.name) || /bert/i.test(m.details?.family));
    const sure = await Promise.all(likely.map(async (m: any) => {
      const res = await fetch(`${root("ollama", urls)}/api/show`, { method: "POST", body: JSON.stringify({ model: m.name }), signal: AbortSignal.timeout(2500) });
      return (await res.json()).capabilities?.includes("embedding");
    }));
    return likely.filter((_: any, i: number) => sure[i]).map((m: any) => `ollama/${m.name}`);
  };
  const lmstudio = async () => {
    const { models = [] } = await get(`${root("lmstudio", urls)}/api/v1/models`);
    return models.filter((m: any) => m.type === "embedding").map((m: any) => `lmstudio/${m.key}`);
  };
  const found = await Promise.all([ollama().catch(() => []), lmstudio().catch(() => [])]);
  // The oldest favourite puts everything on one topic close together
  return found.flat().sort((a: string, b: string) => Number(/nomic-embed-text(:|$)|v1/.test(a)) - Number(/nomic-embed-text(:|$)|v1/.test(b)));
}

const unit = (v: number[]) => {
  const length = Math.hypot(...v) || 1;
  return Float32Array.from(v, (x) => x / length);
};

export async function embed(id: string, texts: string[], urls: Urls): Promise<Float32Array[]> {
  const [host, model] = split(id);
  if (!HOSTS.includes(host as (typeof HOSTS)[number])) throw new Error(`${id} isn't on Ollama or LM Studio`);
  const vectors: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += AT_ONCE) {
    const input = texts.slice(i, i + AT_ONCE).map((t) => prefixFor(model) + t);
    const signal = AbortSignal.timeout(LOADING);
    if (host === "ollama") {
      const res = await postJson("Ollama", `${root(host, urls)}/api/embed`, {}, { model, input, truncate: true }, { signal });
      vectors.push(...(await res.json()).embeddings.map(unit));
    } else {
      const res = await postJson("LM Studio", `${root(host, urls)}/v1/embeddings`, {}, { model, input }, { signal });
      const { data } = await res.json();
      vectors.push(...data.sort((a: any, b: any) => a.index - b.index).map((d: any) => unit(d.embedding)));
    }
  }
  if (vectors.length !== texts.length) throw new Error(`${model} gave back ${vectors.length} answers for ${texts.length} sentences`);
  return vectors;
}

export const pack = (vectors: Float32Array[]) => new Uint8Array(Buffer.concat(vectors.map((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength))));

export function unpack(bytes: Uint8Array, count: number): Float32Array[] {
  const all = new Float32Array(new Uint8Array(bytes).buffer);
  const size = all.length / count;
  return Array.from({ length: count }, (_, i) => all.subarray(i * size, (i + 1) * size));
}

const percentile = (values: number[], p: number) => values.sort((a, b) => a - b)[Math.round((values.length - 1) * p)];

// How alike is "the same thing in other words"? Each model has its own scale,
// so try it on sentences where the answer is known. As alike as nine in ten
// rewordings: missing a repeat is better than accusing someone of one. A model
// that finds different claims on one topic just as alike can't tell.
export async function calibrate(id: string, urls: Urls): Promise<number | null> {
  const known = await prisma.embedder.findUnique({ where: { model: id } });
  if (known) return known.threshold;
  const v = await embed(id, SAME_TOPIC.flat(), urls);
  const reworded: number[] = [];
  const different: number[] = [];
  for (let i = 0; i < v.length; i += 4) {
    const [claim, again, other, otherAgain] = v.slice(i, i + 4);
    reworded.push(likeness(claim, again), likeness(other, otherAgain));
    different.push(likeness(claim, other), likeness(again, otherAgain));
  }
  const low = percentile(reworded, 0.1);
  const high = percentile(different, 0.9);
  const threshold = low > high ? low : null;
  await prisma.embedder.upsert({ where: { model: id }, create: { model: id, threshold }, update: { threshold } });
  return threshold;
}
