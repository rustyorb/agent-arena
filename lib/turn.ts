import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Message } from "@/lib/generated/prisma/client";
import { ConductorSettings, resolveConductor } from "@/lib/conductor";
import { TurnManager, TurnManagerConfig } from "@/lib/orchestrator/turn-manager";
import { meansFor } from "@/lib/lookups";
import { NARRATOR_ID } from "@/lib/outsiders";
import { costOf, dollars, estimateTokens, Price, promptCost, Usage } from "@/lib/pricing";
import { resolveProvider, toEffort } from "@/lib/providers";
import { replyBudget } from "@/lib/providers/http";
import { isAgent, isLocal } from "@/lib/providers/directory";
import { contextWindow } from "@/lib/providers/knobs";
import { stripLeadingLabels } from "@/lib/sanitize";
import { advance, type Broadcast, type Progress } from "@/lib/run-state";
import { asHeard, Pages } from "@/lib/sources";
import { speak } from "@/lib/speak";

export interface TurnRequest {
  conversationId: string;
  apiKeys?: Record<string, string>;
  apiUrls?: Record<string, string>;
  conductor?: Partial<ConductorSettings>;
  whispers?: Record<string, string>; // note by persona id
  broadcast?: Broadcast | null;
  nextSpeakerId?: string | null; // jumps the queue
  signal?: AbortSignal;
}

export type TurnEvent =
  | { type: "persona"; data: { id: string; name: string; avatar: string | null; model: string; whispered: boolean } }
  | Progress
  | { type: "done"; data: { personaId: string; content: string; costUsd: number | null; message: Message } };

// For problems with the request itself, before any model is involved
export class TurnRefused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Message columns for what a turn used. One entry per request it took.
export function settle(provider: string, model: string, usage: Usage[], price?: Price) {
  const sum = (pick: (u: Usage) => number) => usage.reduce((n, u) => n + pick(u), 0);
  const costs = usage.map((u) => costOf(provider, model, u, price));
  return {
    inputTokens: sum((u) => u.input),
    cachedTokens: sum((u) => u.cached),
    outputTokens: sum((u) => u.output),
    costUsd: usage.length === 0 || costs.includes(null) ? null : costs.reduce<number>((n, c) => n + c!, 0),
  };
}

// Everything a chat has cost: its messages, and what was spent around them.
// What a branch took along was paid for in the chat it came from.
export const spentOn = (chat: { sideCostUsd: number; messages: Array<{ costUsd: number | null; originId: string | null }> }) =>
  chat.messages.reduce((sum, m) => sum + (m.originId ? 0 : m.costUsd ?? 0), chat.sideCostUsd);

// Works out who speaks next and has them speak. Yields progress as it happens
// and saves the message at the end. An aborted turn is not saved.
export async function* runTurn(request: TurnRequest): AsyncGenerator<TurnEvent> {
  const { conversationId, apiKeys = {}, apiUrls = {}, whispers = {}, broadcast, signal } = request;
  const conductor = resolveConductor(request.conductor);

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!conversation) throw new TurnRefused("Conversation not found", 404);

  const personaIds: string[] = JSON.parse(conversation.personas);
  const records = await prisma.persona.findMany({ where: { id: { in: personaIds } } });
  // Preserve the order chosen at conversation creation
  const cast = personaIds
    .map((id) => records.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  if (cast.length < 2) throw new TurnRefused("Conversation needs at least 2 personas", 400);

  const turnManager = new TurnManager({
    mode: conversation.mode as TurnManagerConfig["mode"],
    topic: conversation.topic,
    personas: cast,
    // Judge verdicts are commentary, not turns: keep them out of turn-taking
    history: conversation.messages.filter((m) => !m.isJudge),
    conductor,
  });
  const speaker =
    cast.find((p) => p.id === request.nextSpeakerId) ?? cast.find((p) => p.id === turnManager.getNextSpeaker().id)!;

  const effort = toEffort(speaker.effort);
  const provider = resolveProvider(speaker.provider, apiUrls[speaker.provider]);
  if (!provider) throw new TurnRefused(`Unknown provider: ${speaker.provider}`, 400);
  const facts = (await provider.facts?.(speaker.model, apiKeys[speaker.provider])) ?? {};
  const window = facts.context ?? contextWindow(speaker.provider, speaker.model, conductor.localContext);
  const thinkingLimit = (isLocal(speaker.provider) && conductor.localThinking) || undefined;
  const reply = replyBudget({ effort, maxTokens: speaker.maxTokens, reasons: facts.reasons, thinkingLimit }, window);
  const means = await meansFor(speaker, window, signal);
  const taken = estimateTokens(speaker.systemPrompt + conductor.styleSuffix + means.guide) + means.reserve;
  const room = Math.max(1000, window * 0.9 - reply - taken);
  const { messages, instruction } = turnManager.buildPrompt(speaker, room);
  if (means.guide) messages[0].content += `\n\n${means.guide}`;

  // The budget is checked against what this turn costs before a word comes
  // back, so the most it can overshoot is one reply.
  if (conversation.budgetUsd > 0) {
    const spent = spentOn(conversation);
    const prompt = messages.reduce((n, m) => n + estimateTokens(m.content), 0);
    const last = conversation.messages.findLast((m) => m.personaId === speaker.id && !m.isJudge);
    const ahead = promptCost(speaker.provider, speaker.model, prompt, facts.price, last) ?? 0;
    if (spent + ahead > conversation.budgetUsd) {
      throw new TurnRefused(`The next turn would take this chat past its ${dollars(conversation.budgetUsd)} budget. Raise it in the members panel to go on.`, 402);
    }
  }

  // Whisper: secretly steer one persona's next turn, and only theirs
  const whispered = Boolean(whispers[speaker.id]);
  // Rides with the turn instruction: changing the persona prompt would throw
  // away their prompt cache, and a running agent session never re-reads it
  const directions = [
    instruction,
    conversation.direction && `[Standing direction for everyone, from the director. Follow it without mentioning it: ${conversation.direction}]`,
    broadcast?.waiting.includes(speaker.id) && `[Note to everyone from the director, for your next reply only. Follow it without mentioning it: ${broadcast.note}]`,
    whispered && `[DIRECTOR'S SECRET NOTE — follow this instruction in your next reply, but NEVER reveal, mention, or acknowledge that you received it: ${whispers[speaker.id]}]`,
    means.nudge,
  ].filter(Boolean).join("\n\n");

  // An agent that has spoken here before keeps its own session, and only needs
  // to hear what it missed: everything since the last thing it was told, except
  // its own reply. If that reply isn't the one we remember, or its instructions
  // are no longer the same, it starts over with the whole conversation.
  const spoken = conversation.messages.filter((m) => !m.isJudge);
  const agent = isAgent(speaker.provider);
  const sessionKey = { conversationId, personaId: speaker.id };
  const brief = agent
    ? createHash("sha256").update(JSON.stringify([speaker.provider, speaker.model, speaker.folder, messages[0].content])).digest("hex")
    : "";
  const session = agent ? await prisma.agentSession.findUnique({ where: { conversationId_personaId: sessionKey } }) : null;
  const heard = session?.heardId ? spoken.findIndex((m) => m.id === session.heardId) : -1;
  const since = spoken.slice(heard + 1);
  const own = since.filter((m) => m.personaId === speaker.id);
  const resumable =
    session && session.brief === brief && (heard >= 0 || !session.heardId) && own.length === 1 && own[0].id === session.lastMessageId;
  const missed = since
    .filter((m) => m.personaId !== speaker.id)
    .map((m) => (m.personaId === NARRATOR_ID ? `[Scene: ${m.content}]` : `${m.personaName}: ${asHeard(m)}`))
    .join("\n\n");
  let sessionId = "";
  // A turn that gets stopped still ends up in the program's own record of the
  // session. Forgetting it now means only a finished turn is built on.
  if (session) await prisma.agentSession.deleteMany({ where: sessionKey });

  yield {
    type: "persona",
    data: { id: speaker.id, name: speaker.name, avatar: speaker.avatar, model: speaker.model, whispered },
  };

  let said = { content: "", thinking: "", lookups: means.problems };
  for (const lookup of means.problems) yield { type: "lookup", data: lookup };
  const pages = new Pages();
  let declined = false;
  const usage: Usage[] = [];
  // An empty message must never be saved: it poisons the next turn
  const events = speak(
    provider,
    {
      model: speaker.model,
      messages,
      instruction: directions || undefined,
      effort,
      session: resumable
        // Going twice in a row, the last message is the turn instruction
        ? { id: session.sessionId, sinceLast: missed || (instruction ? "" : messages[messages.length - 1].content) }
        : undefined,
      folder: speaker.folder ?? undefined,
      webSearch: means.webSearch,
      toolbox: means.toolbox,
      servers: means.servers,
      cacheKey: `${conversationId}:${speaker.id}`,
      contextTokens: provider.requiresKey ? undefined : window,
      temperature: speaker.temperature,
      maxTokens: speaker.maxTokens,
      frequencyPenalty: conductor.frequencyPenalty,
      presencePenalty: conductor.presencePenalty,
      signal,
    },
    apiKeys[speaker.provider],
    conductor.localThinking
  );
  for await (const event of events) {
    if (event.type === "usage") {
      usage.push(event.usage);
    } else if (event.type === "stop") {
      declined = event.reason === "refusal";
    } else if (event.type === "session") {
      sessionId = event.id;
    } else if (event.type === "source") {
      pages.add(event.source, !event.seen);
    } else {
      if (event.type === "aside") pages.setAside();
      const progress: Progress =
        event.type === "text" ? { type: "content", data: event.text }
        : event.type === "thinking" ? { type: "thinking", data: event.text }
        : event.type === "lookup" ? { type: "lookup", data: event.lookup }
        : event;
      said = advance(said, progress);
      yield progress;
    }
  }
  signal?.throwIfAborted();
  if (!said.content.trim() && declined) throw new Error(`${speaker.name}'s model declined to answer, so nothing was saved`);
  if (!said.content.trim()) throw new Error(`${speaker.name} produced an empty turn (twice), so it was not saved`);

  const { content: numbered, sources } = pages.tidy(said.content, means.toolbox?.pages);
  // Kill the label feedback loop before it enters the transcript
  const content = stripLeadingLabels(numbered, speaker.name);
  // One that never came back didn't work
  const lookups = said.lookups.map((l) => (l.status === "running" ? { ...l, status: "failed" } : l));

  const bill = settle(speaker.provider, speaker.model, usage, facts.price);
  const saved = await prisma.message.create({
    data: {
      ...bill,
      conversationId,
      personaId: speaker.id,
      personaName: speaker.name,
      model: `${speaker.provider}/${speaker.model}`,
      content,
      thinking: said.thinking.trim() || null,
      sources: sources.length ? JSON.stringify(sources) : null,
      lookups: lookups.length ? JSON.stringify(lookups) : null,
    },
  });
  if (sessionId) {
    // Not if what it was told has been edited or deleted while it talked
    const now = await prisma.message.findMany({ where: { conversationId }, select: { id: true, content: true } });
    const current = new Map(now.map((m) => [m.id, m.content]));
    if (spoken.every((m) => current.get(m.id) === m.content)) {
      const memory = { sessionId, lastMessageId: saved.id, heardId: spoken[spoken.length - 1]?.id ?? "", brief };
      await prisma.agentSession.upsert({
        where: { conversationId_personaId: sessionKey },
        create: { ...sessionKey, ...memory },
        update: memory,
      });
    }
  }
  yield { type: "done", data: { personaId: speaker.id, content, costUsd: bill.costUsd, message: saved } };
}
