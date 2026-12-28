// The whole chat as one sound file. Every line becomes a clip, the same ones
// reading aloud uses, and the file is those clips one after the other. It's put
// together while it's being sent, so its length never matters.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { prisma } from "@/lib/db";
import type { Clip, Conversation, Message } from "@/lib/generated/prisma/client";
import { NARRATOR_ID } from "@/lib/outsiders";
import { chatChanged } from "@/lib/runner";
import { castVoices, checkBudget, clipFile, keyOf, makeClip, SpeechRefused } from "./clips";
import { CHARS_PER_MINUTE, SpeechChoice, VoiceRef } from "./engines";
import { modelsOf, priceFor, Settings, whyNot } from "./index";
import type { PodcastQuote, PodcastState } from "./podcast-state";
import { cleanForSpeech } from "./text";
import { HEADER, silence, wavHeader } from "./wav";

interface Line {
  message: Message;
  ref: VoiceRef;
  clip: Clip | null; // made before
  minutes: number;
  costUsd: number | null; // still to pay, roughly
}

interface Job {
  state: PodcastState;
  title: string;
  names: string[];
  parts: Array<{ clip: string; pause: number }>;
  abort: AbortController;
}

const store = globalThis as unknown as { arenaPodcasts?: Map<string, Job> };
const jobs: Map<string, Job> = (store.arenaPodcasts ??= new Map());

const NOTHING = "Nobody has said anything that can be read aloud yet";

async function plan(id: string, choice: SpeechChoice | null, settings: Settings) {
  const chat = await prisma.conversation.findUnique({
    where: { id }, include: { messages: { orderBy: { createdAt: "asc" }, include: { clips: true } } },
  });
  if (!chat) throw new SpeechRefused("Conversation not found", 404);
  const said = chat.messages.map((m) => ({ ...m, text: cleanForSpeech(m.content) })).filter((m) => m.text);
  const cast = await castVoices(chat, said.map((m) => m.personaId), choice, settings);
  const lines: Line[] = [];
  for (const { clips, text, ...message } of said) {
    const ref = cast[message.personaId];
    if (!ref) throw new SpeechRefused("Choose who reads aloud in Settings first. A browser’s own voices can’t be recorded.", 400);
    const clip = await ready(clips, ref, text);
    const model = clip ? undefined : (await modelsOf(ref.engine, settings)).find((m) => m.id === ref.model);
    lines.push({
      message, ref, clip,
      minutes: clip ? clip.seconds / 60 : text.length / CHARS_PER_MINUTE,
      costUsd: clip ? 0 : priceFor(model, text.length),
    });
  }
  if (lines.length === 0) throw new SpeechRefused(NOTHING, 400);
  return { chat, lines };
}

export async function quotePodcast(id: string, choice: SpeechChoice | null, settings: Settings): Promise<PodcastQuote> {
  const { chat, lines } = await plan(id, choice, settings);
  const costUsd = lines.reduce((n, l) => n + (l.costUsd ?? 0), 0);
  const refusal = await checkBudget(chat, costUsd).then(() => null, (error: Error) => error.message);
  const job = jobs.get(id);
  return {
    lines: lines.length,
    ready: lines.filter((l) => l.clip).length,
    minutes: lines.reduce((n, l) => n + l.minutes, 0),
    costUsd,
    unpriced: lines.filter((l) => l.costUsd === null).length,
    refusal,
    made: job?.state.status === "ready" && job.parts.length === lines.length && job.parts.every((p, i) => p.clip === lines[i].clip?.id),
  };
}

export async function startPodcast(id: string, choice: SpeechChoice | null, settings: Settings): Promise<PodcastState> {
  const going = jobs.get(id);
  if (going?.state.status === "making") return going.state;
  const { chat, lines } = await plan(id, choice, settings);
  await checkBudget(chat, lines.reduce((n, l) => n + (l.costUsd ?? 0), 0));
  // Started twice at once: from here to jobs.set nothing waits, so only one gets through
  const other = jobs.get(id);
  if (other?.state.status === "making") return other.state;
  const job: Job = {
    state: { status: "making", done: 0, total: lines.length, error: null },
    title: chat.title,
    names: [...new Set(lines.map((l) => l.message.personaName))],
    parts: [],
    abort: new AbortController(),
  };
  jobs.set(id, job);
  make(job, chat, lines, settings)
    .catch((error: Error) => {
      if (job.abort.signal.aborted) return;
      job.abort.abort();
      job.state = { ...job.state, status: "failed", error: whyNot(error) };
    })
    .finally(() => chatChanged(id)); // for what it cost
  return job.state;
}

export const podcastState = (id: string): PodcastState | null => jobs.get(id)?.state ?? null;

// Chats that are being recorded right now
export const recording = () => [...jobs].filter(([, job]) => job.state.status === "making").map(([id]) => id);

// Lines being read right now are finished and kept. No new ones are started.
export function cancelPodcast(id: string) {
  jobs.get(id)?.abort.abort();
  jobs.delete(id);
}

const AT_ONCE = 3;

async function make(job: Job, chat: Conversation, lines: Line[], settings: Settings) {
  const clips: Array<Clip | null> = [];
  const waiting = lines.entries();
  const work = async () => {
    for (const [i, line] of waiting) {
      clips[i] = line.clip ?? (await makeClip(chat, line.message, line.ref, settings, job.abort.signal).catch((error) => {
        if (error instanceof SpeechRefused && error.status === 404) return null; // deleted meanwhile
        throw error;
      }));
      job.abort.signal.throwIfAborted();
      if (clips[i]) job.state = { ...job.state, done: job.state.done + 1 };
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  // Lines that were read already can have been deleted since, and their sound with them
  const left = new Set((await prisma.message.findMany({ where: { conversationId: chat.id }, select: { id: true } })).map((m) => m.id));
  const read = lines.flatMap(({ message }, i) => (clips[i] && left.has(message.id) ? [{ message, clip: clips[i].id }] : []));
  if (read.length === 0) throw new SpeechRefused(NOTHING, 400);
  job.parts = read.map(({ message, clip }, i) => ({ clip, pause: i === 0 ? 0 : pauseBetween(read[i - 1].message, message) }));
  job.state = { ...job.state, done: read.length, total: read.length, status: "ready" };
}

// The narrator and the judge step in from outside, which takes a moment longer
const pauseBetween = (a: Message, b: Message) =>
  [a, b].some((m) => m.isJudge || m.personaId === NARRATOR_ID) ? 0.8 : 0.4;

async function ready(clips: Clip[], ref: VoiceRef, text: string) {
  const clip = clips.find((c) => c.voiceKey === keyOf(ref, text));
  return clip && (await stat(clipFile(clip.id)).catch(() => null)) ? clip : null;
}

const MOST_BYTES = 0xffffffff - 4096; // a WAV counts its bytes in 32 bits: a day of talking

export async function openPodcast(id: string): Promise<{ name: string; sound: AsyncGenerator<Uint8Array> } | null> {
  const job = jobs.get(id);
  if (job?.state.status !== "ready") return null;
  const gone = () => new SpeechRefused("Part of the recording is gone. Make it again.", 410);
  const sizes = await Promise.all(job.parts.map((p) => stat(clipFile(p.clip)).then((s) => s.size - HEADER))).catch(() => { throw gone(); });
  const length = job.parts.reduce((n, p, i) => n + silence(p.pause).length + sizes[i], 0);
  if (length > MOST_BYTES) throw new SpeechRefused("This chat is over a day long, which is more than one sound file can hold.", 413);
  const header = wavHeader(length, {
    title: job.title, artist: job.names.join(", "), comment: "The voices are AI-generated. Made with Agent Arena.",
  });
  async function* sound() {
    yield header;
    for (const part of job!.parts) {
      if (part.pause) yield silence(part.pause);
      yield* createReadStream(clipFile(part.clip), { start: HEADER });
    }
  }
  return { name: `${job.title} (AI voices).wav`, sound: sound() };
}
