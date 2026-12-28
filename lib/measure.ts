// Reads along with a chat in the background, for the Dynamics page. Nothing
// waits for it, and when something goes wrong it leaves a gap: a made-up value
// would look like a finding.
import { NoAnswer } from "@/lib/ask-json";
import { ConductorSettings, resolveConductor } from "@/lib/conductor";
import { prisma } from "@/lib/db";
import { compare, Compared, Dynamics, dynamicsOf, Label } from "@/lib/dynamics";
import { calibrate, embed, pack, unpack } from "@/lib/embed";
import { contains, findProposition, label, labellings } from "@/lib/labels";
import { HUMAN_ID, isOutsider } from "@/lib/outsiders";
import { dollars, estimateTokens, promptCost, Usage } from "@/lib/pricing";
import { resolveProvider } from "@/lib/providers";
import { isLocal, providerName } from "@/lib/providers/directory";
import { windowOf } from "@/lib/providers/knobs";
import { countWords, splitSentences } from "@/lib/sentences";
import { spentOn } from "@/lib/spending";
import { settle } from "@/lib/turn";

export interface Access {
  apiKeys: Record<string, string>;
  apiUrls: Record<string, string>;
  conductor?: Partial<ConductorSettings>;
}

interface Reader {
  busy: boolean;
  again: boolean; // something changed meanwhile
  abort?: AbortController; // of what it's doing now
  tries: Map<string, number>; // failed attempts, by what was asked
  failed: Set<string>; // what failed since something last worked
  trouble: { labels?: string; sentences?: string };
  compared: { by: string | null; parts: Compared[] }; // so it isn't worked out again for every new label
}

const TRIES = 3;
const GIVE_UP = 3; // failures in a row
const LABELS_AT_ONCE = 4; // a local server takes them one by one anyway
const EMBED_AT_ONCE = 16; // messages

// On globalThis for the same reason as the runner's drivers
const store = globalThis as unknown as { arenaReaders?: Map<string, Reader> };
const readers = (store.arenaReaders ??= new Map());

function reader(id: string): Reader {
  let r = readers.get(id);
  if (!r) readers.set(id, (r = { busy: false, again: false, tries: new Map(), failed: new Set(), trouble: {}, compared: { by: null, parts: [] } }));
  return r;
}

// Chats being read right now, and ending it. The next change to the chat starts
// it again.
export const measuring = () => [...readers].filter(([, r]) => r.busy && !r.abort?.signal.aborted).map(([id]) => id);

export function stopMeasuring(id: string) {
  const r = readers.get(id);
  if (!r?.busy) return;
  r.again = false;
  r.abort?.abort();
}

const load = (id: string) =>
  prisma.conversation.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: "asc" }, include: { label: true, vectors: true } } },
  });
type Chat = NonNullable<Awaited<ReturnType<typeof load>>>;

const heardIn = (chat: Chat) => chat.messages.filter((m) => !m.isJudge);

const unlabelled = (chat: Chat) =>
  chat.labelModel && chat.proposition !== null
    ? labellings(heardIn(chat), chat.labelModel, chat.proposition).filter((job) => (job.message as Chat["messages"][number]).label?.basis !== job.basis)
    : [];

const comparable = (chat: Chat) =>
  chat.messages.filter((m) => !m.isJudge && (m.personaId === HUMAN_ID || !isOutsider(m.personaId)));

const compared = (m: Chat["messages"][number], model: string | null) =>
  m.vectors !== null && m.vectors.model === model && m.vectors.sentences === JSON.stringify(splitSentences(m.content));

// Catches up with a chat. `tell` is called whenever there's more to see.
// `afresh` also tries what failed too often before.
export async function measure(id: string, access: () => Promise<Access>, tell: () => void, afresh = false) {
  const r = reader(id);
  if (afresh) r.tries.clear();
  r.again = true;
  const start = !r.busy;
  r.busy = true;
  if (afresh) tell(); // the page is waiting to hear that it started
  if (!start) return;
  try {
    while (r.again) {
      r.again = false;
      r.trouble = {};
      r.failed.clear();
      const { signal } = (r.abort = new AbortController());
      const with_ = await access();
      while (!signal.aborted && (await compareSome(id, with_, r))) tell();
      while (!signal.aborted && (await labelSome(id, with_, r, signal))) tell();
    }
  } catch (error) {
    console.error(`Measuring ${id}:`, error);
    r.trouble.labels = "Something went wrong while measuring.";
  } finally {
    r.busy = false;
    tell();
  }
}

// Both of these do a bit of work and say whether it's worth coming back for more

async function compareSome(id: string, { apiUrls }: Access, r: Reader): Promise<boolean> {
  const chat = await load(id);
  if (!chat?.embedModel) return false;
  const model = chat.embedModel;
  const todo = comparable(chat).filter((m) => !compared(m, model)).slice(0, EMBED_AT_ONCE);
  try {
    await calibrate(model, apiUrls);
    if (!todo.length) return false;
    const sentences = todo.map((m) => splitSentences(m.content));
    const vectors = await embed(model, sentences.flat(), apiUrls);
    for (const [i, m] of todo.entries()) {
      const data = { model, sentences: JSON.stringify(sentences[i]), vectors: pack(vectors.splice(0, sentences[i].length)) };
      // It may have been deleted meanwhile
      await prisma.turnVectors.upsert({ where: { messageId: m.id }, create: { messageId: m.id, ...data }, update: data }).catch(() => {});
    }
    return todo.length === EMBED_AT_ONCE;
  } catch (error) {
    r.trouble.sentences = (error as Error).message.slice(0, 300);
    return false;
  }
}

async function labelSome(id: string, { apiKeys, apiUrls, conductor }: Access, r: Reader, signal: AbortSignal): Promise<boolean> {
  const chat = await load(id);
  if (!chat?.labelModel) return false;
  const slash = chat.labelModel.indexOf("/");
  const [providerId, model] = [chat.labelModel.slice(0, slash), chat.labelModel.slice(slash + 1)];
  const provider = resolveProvider(providerId, apiUrls[providerId]);
  const apiKey = apiKeys[providerId];
  const refuse = (why: string) => {
    r.trouble.labels = why;
    return false;
  };
  if (!provider) return refuse(`${providerName(providerId)} isn’t set up any more.`);
  if (provider.requiresKey && !apiKey) return refuse(`Needs your ${providerName(providerId)} key.`);

  const { localContext, localThinking } = resolveConductor(conductor);
  const facts = (await provider.facts?.(model, apiKey)) ?? {};
  const { price } = facts;
  const config = {
    model, temperature: 0, effort: "low" as const, maxTokens: 600,
    contextTokens: provider.requiresKey ? undefined : windowOf(providerId, model, facts, localContext),
    signal,
  };
  const pay = async (usage: Usage[]) => {
    const { costUsd } = settle(providerId, model, usage, price);
    if (costUsd) await prisma.conversation.updateMany({ where: { id }, data: { sideCostUsd: { increment: costUsd } } });
  };
  const failed = async (what: string, error: unknown) => {
    if (error instanceof NoAnswer) await pay(error.usage);
    if (signal.aborted) return; // stopped, so it says nothing about the model
    r.tries.set(what, (r.tries.get(what) ?? 0) + 1);
    r.failed.add(what);
    r.trouble.labels = (error as Error).message.slice(0, 300);
  };
  const spent = await spentOn(id);
  const overBudget = (prompt: string) => {
    const ahead = promptCost(providerId, model, estimateTokens(prompt), price) ?? 0;
    return chat.budgetUsd > 0 && spent + ahead > chat.budgetUsd;
  };
  const broke = () => refuse(`This chat has used up its ${dollars(chat.budgetUsd)} budget.`);

  if (chat.proposition === null) {
    if (!chat.messages.length || (r.tries.get(chat.topic) ?? 0) >= TRIES) return false;
    if (overBudget(chat.topic)) return broke();
    try {
      const { value, usage } = await findProposition(provider, config, apiKey, chat.topic, localThinking);
      await pay(usage);
      // Unless they wrote one themselves meanwhile, or changed the topic
      await prisma.conversation.updateMany({ where: { id, proposition: null, topic: chat.topic }, data: { proposition: value } });
      return true;
    } catch (error) {
      await failed(chat.topic, error);
      return false;
    }
  }

  const tries = (job: { basis: string }) => r.tries.get(job.basis) ?? 0;
  const todo = unlabelled(chat);
  if (!todo.length) delete r.trouble.labels; // what failed worked after all
  // What failed before goes last, so it can't hold up the others
  const jobs = todo.filter((job) => tries(job) < TRIES && !r.failed.has(job.basis))
    .sort((a, b) => tries(a) - tries(b)).slice(0, isLocal(providerId) ? 1 : LABELS_AT_ONCE);
  if (!jobs.length) return false;
  if (overBudget(jobs.flatMap((job) => job.messages).map((m) => m.content).join())) return broke();
  const done = await Promise.all(jobs.map(async (job) => {
    try {
      const { value, usage } = await label(provider, config, apiKey, job, localThinking);
      await pay(usage);
      const data = { basis: job.basis, ...value };
      await prisma.turnLabel.upsert({ where: { messageId: job.message.id }, create: { messageId: job.message.id, ...data }, update: data }).catch(() => {});
      return true;
    } catch (error) {
      await failed(job.basis, error);
      return false;
    }
  }));
  if (done.includes(true)) r.failed.clear();
  // After a few in a row the next ones won't work either. The next turn has
  // another go.
  return r.failed.size < GIVE_UP;
}

export interface Reading extends Dynamics {
  labelModel: string | null;
  embedModel: string | null;
  proposition: string | null;
  busy: boolean;
  waiting: number; // turns that still need a label
  trouble: Reader["trouble"];
  coarse: boolean; // the embedding model can't tell rewordings from other claims
  threshold: number | null;
}

// What there is to show right now
export async function readDynamics(id: string): Promise<Reading | null> {
  const chat = await load(id);
  if (!chat) return null;
  const { labelModel, embedModel, proposition } = chat;
  const embedder = embedModel ? await prisma.embedder.findUnique({ where: { model: embedModel } }) : null;
  const r = reader(id);
  const stale = new Set(unlabelled(chat).map((job) => job.message.id));

  const said = comparable(chat).map((m) => {
    const texts = compared(m, embedModel) ? (JSON.parse(m.vectors!.sentences) as string[]) : null;
    const vectors = texts && unpack(m.vectors!.vectors, texts.length);
    return {
      id: m.id, personaId: m.personaId, name: m.personaId === HUMAN_ID ? "You" : m.personaName, content: m.content,
      counts: !isOutsider(m.personaId),
      label: labelModel && m.label && proposition !== null && !stale.has(m.id)
        ? ({ quote: m.label.quote, stance: m.label.stance, reply: m.label.reply, because: m.label.because, praise: m.label.praise } as Label)
        : null,
      sentences: texts && texts.map((text, i) => ({ text, words: countWords(text), vector: vectors![i] })),
    };
  });
  r.compared = { by: embedModel, parts: compare(said, embedder?.threshold ?? null, r.compared.by === embedModel ? r.compared.parts : []) };
  return {
    ...dynamicsOf(said, r.compared.parts, JSON.parse(chat.personas), contains),
    labelModel, embedModel, proposition,
    busy: r.busy, waiting: labelModel ? (proposition === null ? said.filter((s) => s.counts).length : stale.size) : 0, trouble: r.trouble,
    coarse: Boolean(embedder && embedder.threshold === null), threshold: embedder?.threshold ?? null,
  };
}
