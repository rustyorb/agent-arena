// Branches: a new chat with everything up to one message, going its own way
// from there. The two share nothing afterwards, so either can be deleted.
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Message } from "@/lib/generated/prisma/client";
import { isOutsider } from "@/lib/outsiders";
import { addUp, type Marks, readScoreboard, type Scoreboard, type Verdict } from "@/lib/verdict";

export async function branchOff(chatId: string, messageId: string) {
  const source = await prisma.conversation.findUnique({
    where: { id: chatId },
    include: { messages: { orderBy: { createdAt: "asc" } }, run: true },
  });
  const at = source?.messages.findIndex((m) => m.id === messageId) ?? -1;
  if (!source || at < 0) return null;

  // Whatever isn't about this one chat's life comes along
  const { id, title, createdAt, updatedAt, status, scores, branchedFromId, branchedAtId, sideCostUsd, messages, run, ...settings } = source;
  const kept = messages.slice(0, at + 1).map((message) => ({ message, copy: randomUUID() }));
  const scoreboard = scoresAfter(messages, at, scores);

  const branch = await prisma.conversation.create({
    data: {
      ...settings,
      title: await freeTitle(title),
      scores: scoreboard && JSON.stringify(scoreboard),
      branchedFromId: id,
      branchedAtId: messageId,
      messages: { createMany: { data: kept.map(({ message: { id, conversationId, ...m }, copy }) => ({ ...m, id: copy, originId: m.originId ?? id })) } },
      ...(run && { run: { create: { delay: run.delay, conductor: run.conductor, apiUrls: run.apiUrls } } }),
    },
  });
  await copyMeasurements(id, new Map(kept.map(({ message, copy }) => [message.id, copy])));
  return branch;
}

// They hold for the copies as well, and cost something to make again. The page
// can do without, so it's no reason for a branch to fail.
async function copyMeasurements(chatId: string, copies: Map<string, string>) {
  const where = { message: { conversationId: chatId } };
  const moved = <T extends { messageId: string }>(rows: T[]) =>
    rows.flatMap((row) => (copies.has(row.messageId) ? [{ ...row, messageId: copies.get(row.messageId)! }] : []));
  try {
    await prisma.turnLabel.createMany({ data: moved(await prisma.turnLabel.findMany({ where })) });
    await prisma.turnVectors.createMany({ data: moved(await prisma.turnVectors.findMany({ where })) });
  } catch (error) {
    console.error(`Copying measurements from ${chatId}:`, error);
  }
}

// "Branch: Night shift", then "Branch 2: Night shift". In front, because lists
// cut long titles off at the end.
async function freeTitle(title: string) {
  const base = title.replace(/^Branch( \d+)?: /, "");
  const taken = await prisma.conversation.findMany({ where: { title: { startsWith: "Branch", endsWith: `: ${base}` } }, select: { title: true } });
  let name = `Branch: ${base}`;
  for (let n = 2; taken.some((c) => c.title === name); n++) name = `Branch ${n}: ${base}`;
  return name;
}

// The scoreboard as it stood after messages[at]
export function scoresAfter(messages: Message[], at: number, now: string | null): Scoreboard | null {
  const last = messages.slice(0, at + 1).findLastIndex((m) => m.isJudge);
  if (last < 0) return null;
  const later = messages.slice(at + 1).some((m) => m.isJudge);
  const verdict = messages[last];
  const then = !later && now ? readScoreboard(now) : verdict.scores ? readScoreboard(verdict.scores) : fromVerdicts(messages.slice(0, last + 1), now);
  // What was judged can only be what was said before the verdict. Fewer, if
  // some of it was deleted since.
  const before = messages.slice(0, last).filter((m) => !m.isJudge && !isOutsider(m.personaId)).length;
  return { ...then, lastJudgedCount: Math.min(then.lastJudgedCount, before) };
}

// Verdicts from before they kept their scoreboard still have the marks: in
// what the card shows, or, older still, in their text:
// "**Ann** — Logic 7/10 · Persuasion 8/10 · Style 6/10"
function fromVerdicts(messages: Message[], now: string | null): Scoreboard {
  const ids = new Map(Object.entries(readScoreboard(now).totals).map(([id, t]) => [t.name, id]));
  messages.forEach((m) => { if (!m.isJudge && !ids.has(m.personaName)) ids.set(m.personaName, m.personaId); });

  const history = messages.filter((m) => m.isJudge).map(({ content, verdict }): Record<string, Marks> => {
    if (verdict) return Object.fromEntries((JSON.parse(verdict) as Verdict).scores.map(({ personaId, logic, persuasion, style }) => [personaId, { logic, persuasion, style }]));
    const lines = content.matchAll(/^\*\*(.+?)\*\* — Logic ([\d.]+)\/10 · Persuasion ([\d.]+)\/10 · Style ([\d.]+)\/10/gm);
    return Object.fromEntries([...lines].flatMap(([, name, logic, persuasion, style]) =>
      ids.has(name) ? [[ids.get(name)!, { logic: Number(logic), persuasion: Number(persuasion), style: Number(style) }]] : []));
  });
  const board: Scoreboard = { rounds: history.length, lastJudgedCount: Infinity, history, totals: {} };
  addUp(board, Object.fromEntries([...ids].map(([name, id]) => [id, name])));
  return board;
}

const brief = { id: true, title: true, branchedFromId: true, branchedAtId: true, createdAt: true } as const;

// Where a chat came from, what came from it, and every chat it still shares
// messages with. The last holds when the chat in between has been deleted.
export async function relativesOf(chatId: string) {
  const chat = await prisma.conversation.findUnique({ where: { id: chatId }, select: brief });
  if (!chat) return null;
  // Not a join: SQLite can't index the coalesce, and compares every pair
  const sharing = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT DISTINCT conversationId AS id FROM Message
    WHERE conversationId <> ${chatId}
      AND coalesce(originId, id) IN (SELECT coalesce(originId, id) FROM Message WHERE conversationId = ${chatId})`;
  const [from, branches, family] = await Promise.all([
    chat.branchedFromId ? prisma.conversation.findUnique({ where: { id: chat.branchedFromId }, select: brief }) : null,
    prisma.conversation.findMany({ where: { branchedFromId: chatId }, select: brief, orderBy: { createdAt: "asc" } }),
    prisma.conversation.findMany({ where: { id: { in: sharing.map((c) => c.id) } }, select: brief, orderBy: { createdAt: "asc" } }),
  ]);
  return { isBranch: chat.branchedFromId !== null, from, branches, family };
}
