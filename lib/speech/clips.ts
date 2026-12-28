// What's been said, as sound. A clip is made once and kept: the file in
// ~/.agent-arena/audio, and a row that says what it cost.
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { prisma } from "@/lib/db";
import type { Clip, Conversation, Message, Prisma } from "@/lib/generated/prisma/client";
import { HUMAN_ID, NARRATOR_ID } from "@/lib/outsiders";
import { dollars } from "@/lib/pricing";
import { spentOn } from "@/lib/spending";
import { assignVoices, goodVoices } from "./casting";
import { parseVoice, SpeechChoice, VoiceRef } from "./engines";
import { modelsOf, priceFor, Settings, voiceOver } from "./index";
import { cleanForSpeech } from "./text";
import { secondsOf, wavHeader } from "./wav";

const FOLDER = join(homedir(), ".agent-arena", "audio");
export const clipFile = (id: string) => join(FOLDER, `${id}.wav`);

export class SpeechRefused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Everybody's voice: their own, or one of the chosen service's that nobody
// else in this chat has. Without either they're left out.
export async function castVoices(chat: Conversation, choice: SpeechChoice | null, settings: Settings): Promise<Record<string, VoiceRef>> {
  const members: string[] = JSON.parse(chat.personas);
  // People who have left still have lines in it. Last, so they change nothing
  // for the others.
  const heard = await prisma.message.findMany({
    where: { conversationId: chat.id }, distinct: ["personaId"], orderBy: { createdAt: "asc" }, select: { personaId: true },
  });
  const ids = [...new Set([...members, ...(chat.judgeId ? [chat.judgeId] : []), NARRATOR_ID, HUMAN_ID, ...heard.map((m) => m.personaId)])];
  const cast: Record<string, VoiceRef> = {};
  for (const p of await prisma.persona.findMany({ where: { id: { in: ids } }, select: { id: true, voice: true } })) {
    const voice = parseVoice(p.voice);
    if (voice) cast[p.id] = voice;
  }
  if (choice) {
    const model = (await modelsOf(choice.engine, settings)).find((m) => m.id === choice.model);
    if (!model) throw new Error("The model that reads aloud is gone. Pick another one in Settings.");
    const rest = assignVoices(ids.filter((id) => !cast[id]), goodVoices(model.voices.map((v) => v.id)), Object.values(cast).map((v) => v.voice));
    for (const [id, voice] of Object.entries(rest)) cast[id] = { ...choice, voice };
  }
  return cast;
}

// What reading aloud has cost a chat. It comes out of the same budget as the
// talking.
export async function speechSpend(conversationId: string) {
  const where = { message: { conversationId } };
  const [sum, unpriced] = await Promise.all([
    prisma.clip.aggregate({ where, _sum: { costUsd: true } }),
    prisma.clip.count({ where: { ...where, costUsd: null } }),
  ]);
  return { total: sum._sum.costUsd ?? 0, unpriced };
}

export async function checkBudget(chat: Conversation, ahead: number) {
  if (chat.budgetUsd <= 0 || ahead <= 0) return;
  if ((await spentOn(chat.id)) + ahead > chat.budgetUsd) {
    throw new SpeechRefused(`The voices would take this chat past its ${dollars(chat.budgetUsd)} budget. Raise it in the members panel.`, 402);
  }
}

// The text is part of the key: messages can be edited
export const keyOf = (ref: VoiceRef, text: string) =>
  createHash("sha256").update(JSON.stringify([ref.engine, ref.model, ref.voice, text])).digest("hex");

// Every open page asks for the same line at the same moment, and it should be
// paid for once. On globalThis because Next bundles each route separately.
const store = globalThis as unknown as { arenaClips?: Map<string, Promise<Clip>> };
const making: Map<string, Promise<Clip>> = (store.arenaClips ??= new Map());

export async function makeClip(chat: Conversation, message: Message, ref: VoiceRef, settings: Settings): Promise<Clip> {
  const text = cleanForSpeech(message.content);
  const voiceKey = keyOf(ref, text);
  const id = `${message.id}:${voiceKey}`;
  let clip = making.get(id);
  if (!clip) {
    clip = make(chat, message, ref, text, voiceKey, settings).finally(() => making.delete(id));
    making.set(id, clip);
  }
  return clip;
}

async function make(chat: Conversation, message: Message, ref: VoiceRef, text: string, voiceKey: string, settings: Settings): Promise<Clip> {
  const where = { messageId_voiceKey: { messageId: message.id, voiceKey } };
  const before = await prisma.clip.findUnique({ where });
  if (before && existsSync(clipFile(before.id))) return before;
  const model = (await modelsOf(ref.engine, settings)).find((m) => m.id === ref.model);
  await checkBudget(chat, priceFor(model, text.length) ?? 0);

  const { pcm, costUsd } = await voiceOver(ref, text, settings);
  const id = before?.id ?? randomUUID();
  await mkdir(FOLDER, { recursive: true });
  // In one go, so nobody ever gets half a file
  await writeFile(`${clipFile(id)}.part`, Buffer.concat([wavHeader(pcm.length), pcm]));
  await rename(`${clipFile(id)}.part`, clipFile(id));
  const made = {
    seconds: secondsOf(pcm.length),
    // When its file was lost, the first time was paid for as well
    costUsd: costUsd === null || before?.costUsd === null ? null : costUsd + (before?.costUsd ?? 0),
  };
  try {
    return await prisma.clip.upsert({ where, create: { id, messageId: message.id, voiceKey, ...made }, update: made });
  } catch (error) {
    await rm(clipFile(id), { force: true }); // the message was deleted meanwhile
    throw error;
  }
}

// Call before the messages go: the rows go along with them, the files don't
export async function deleteClipFiles(where: Prisma.MessageWhereInput) {
  const clips = await prisma.clip.findMany({ where: { message: where }, select: { id: true } });
  await Promise.all(clips.map((c) => rm(clipFile(c.id), { force: true }).catch(() => {})));
}
