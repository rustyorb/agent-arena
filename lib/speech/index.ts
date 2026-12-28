// Speech on the server: which engine, with what key, at which address.
import { createHash } from "node:crypto";
import { elevenlabs } from "./elevenlabs";
import { engineInfo, ENGINES, SpeechModel, VoiceRef } from "./engines";
import { gemini } from "./gemini";
import { openaiShape } from "./openai-shape";
import { splitForSpeech } from "./text";
import type { Access, SpeechEngine } from "./types";
import { even, normalize } from "./wav";
import { xai } from "./xai";

const own: Record<string, SpeechEngine> = { gemini, xai, elevenlabs };
const engines = Object.fromEntries(ENGINES.map(({ id }) => [id, own[id] ?? openaiShape(id)]));

// Keys and addresses as the page sends them: by engine, always together, so a
// key only ever goes to the address it was saved with
export interface Settings {
  apiKeys?: Record<string, string>;
  apiUrls?: Record<string, string>;
}

function accessTo(engine: string, { apiKeys = {}, apiUrls = {} }: Settings): Access {
  const info = engineInfo(engine);
  if (!info) throw new Error("There is no such voice service");
  let url = (apiUrls[engine]?.trim() || info.url).replace(/\/+$/, "");
  if (!url) throw new Error(`${info.name} needs an address. Add it in Settings.`);
  // People paste where the server is, not where its API starts
  if (/^https?:\/\/[^/]+$/.test(url) && (engine === "kokoro" || engine === "own-speech")) url += "/v1";
  const key = apiKeys[engine]?.trim() || undefined;
  if (info.key === "required" && !key) throw new Error(`${info.name} needs a key. Add it in Settings.`);
  return { url, key };
}

const HOUR = 3600_000;
const lists = new Map<string, { at: number; models: Promise<SpeechModel[]> }>();

// Every line that's read needs the prices and limits, so they're kept a while
export async function modelsOf(engine: string, settings: Settings, fresh = false): Promise<SpeechModel[]> {
  const access = accessTo(engine, settings);
  const id = createHash("sha256").update(JSON.stringify([engine, access])).digest("hex");
  let list = lists.get(id);
  if (fresh || !list || Date.now() - list.at > HOUR) {
    list = { at: Date.now(), models: engines[engine].models(access) };
    lists.set(id, list);
    list.models.catch(() => lists.delete(id));
  }
  return list.models;
}

const PIECE = 3000; // short enough that starting one over is no loss
const LONGEST = 180_000;

// Has `text` read, which must be cleaned already
export async function voiceOver(ref: VoiceRef, text: string, settings: Settings): Promise<{ pcm: Buffer; costUsd: number | null }> {
  const access = accessTo(ref.engine, settings);
  const model = (await modelsOf(ref.engine, settings)).find((m) => m.id === ref.model);
  const pieces: Buffer[] = [];
  let costUsd: number | null = 0;
  for (const piece of splitForSpeech(text, Math.min(PIECE, model?.maxChars ?? PIECE))) {
    const sound = await engines[ref.engine].say(
      { model: ref.model, voice: ref.voice, text: piece, signal: AbortSignal.timeout(LONGEST) }, access
    );
    if (sound.pcm.length < 2) throw new Error(`${engineInfo(ref.engine)!.name} sent no sound`);
    pieces.push(normalize(sound));
    const cost: number | null = sound.costUsd ?? priceFor(model, piece.length);
    costUsd = costUsd === null || cost === null ? null : costUsd + cost;
  }
  return { pcm: even(Buffer.concat(pieces)), costUsd };
}

// Errors as the page should put them
export const whyNot = (error: unknown) => {
  const { message } = error as Error;
  return /fetch failed|timeout/i.test(message) ? "The voice service didn’t answer. Is it running?" : message;
};

export const priceFor = (model: SpeechModel | undefined, characters: number): number | null =>
  model && model.perMillion !== null ? (characters * model.perMillion) / 1e6 : null;
