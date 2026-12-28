import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Message } from "@/lib/generated/prisma/client";
import { ConductorSettings, resolveConductor } from "@/lib/conductor";
import { TurnManager, TurnManagerConfig } from "@/lib/orchestrator/turn-manager";
import { NARRATOR_ID } from "@/lib/outsiders";
import { costOf, dollars, estimateTokens, Price, promptCost, Usage } from "@/lib/pricing";
import { ChatEvent, resolveProvider, toEffort } from "@/lib/providers";
import { replyBudget } from "@/lib/providers/http";
import { isAgent } from "@/lib/providers/directory";
import { contextWindow } from "@/lib/providers/knobs";
import { stripLeadingLabels } from "@/lib/sanitize";

export interface TurnRequest {
  conversationId: string;
  apiKeys?: Record<string, string>;
  apiUrls?: Record<string, string>;
  conductor?: Partial<ConductorSettings>;
  whispers?: Record<string, string>; // note by persona id
  nextSpeakerId?: string | null; // jumps the queue
  signal?: AbortSignal;
}

export type TurnEvent =
  | { type: "persona"; data: { id: string; name: string; avatar: string | null; model: string; whispered: boolean } }
  | { type: "thinking"; data: string }
  | { type: "content"; data: string }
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

// Works out who speaks next and has them speak. Yields progress as it happens
// and saves the message at the end. An aborted turn is not saved.
export async function* runTurn(request: TurnRequest): AsyncGenerator<TurnEvent> {
  const { conversationId, apiKeys = {}, apiUrls = {}, whispers = {}, signal } = request;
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
  const reply = replyBudget({ effort, maxTokens: speaker.maxTokens, reasons: facts.reasons }, window);
  const room = Math.max(1000, window * 0.9 - reply - estimateTokens(speaker.systemPrompt + conductor.styleSuffix));
  const { messages, instruction } = turnManager.buildPrompt(speaker, room);

  // The budget is checked against what this turn costs before a word comes
  // back, so the most it can overshoot is one reply.
  if (conversation.budgetUsd > 0) {
    const spent = conversation.messages.reduce((sum, m) => sum + (m.costUsd ?? 0), 0);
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
    whispered && `[DIRECTOR'S SECRET NOTE — follow this instruction in your next reply, but NEVER reveal, mention, or acknowledge that you received it: ${whispers[speaker.id]}]`,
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
    .map((m) => (m.personaId === NARRATOR_ID ? `[Scene: ${m.content}]` : `${m.personaName}: ${m.content}`))
    .join("\n\n");
  let sessionId = "";
  // A turn that gets stopped still ends up in the program's own record of the
  // session. Forgetting it now means only a finished turn is built on.
  if (session) await prisma.agentSession.deleteMany({ where: sessionKey });

  yield {
    type: "persona",
    data: { id: speaker.id, name: speaker.name, avatar: speaker.avatar, model: speaker.model, whispered },
  };

  let content = "";
  let thinking = "";
  const usage: Usage[] = [];
  const speak = (maxTokens: number): AsyncGenerator<ChatEvent> =>
    provider.chat(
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
        cacheKey: `${conversationId}:${speaker.id}`,
        contextTokens: provider.requiresKey ? undefined : window,
        temperature: speaker.temperature,
        maxTokens,
        frequencyPenalty: conductor.frequencyPenalty,
        presencePenalty: conductor.presencePenalty,
        signal,
      },
      apiKeys[speaker.provider]
    );

  // Thinking models can burn the whole token budget on reasoning and say
  // nothing. Retry once with a lifted cap: an empty message must never be
  // saved, it poisons the next turn.
  for (const maxTokens of [speaker.maxTokens, Math.max(4096, speaker.maxTokens * 2)]) {
    thinking = "";
    for await (const event of speak(maxTokens)) {
      if (event.type === "thinking") {
        thinking += event.text;
        yield { type: "thinking", data: event.text };
      } else if (event.type === "usage") {
        usage.push(event.usage);
      } else if (event.type === "session") {
        sessionId = event.id;
      } else {
        content += event.text;
        yield { type: "content", data: event.text };
      }
    }
    if (content.trim()) break;
  }
  signal?.throwIfAborted();
  if (!content.trim()) throw new Error(`${speaker.name} produced an empty turn (twice), so it was not saved`);

  // Kill the label feedback loop before it enters the transcript
  content = stripLeadingLabels(content, speaker.name);

  const bill = settle(speaker.provider, speaker.model, usage, facts.price);
  const saved = await prisma.message.create({
    data: {
      ...bill,
      conversationId,
      personaId: speaker.id,
      personaName: speaker.name,
      model: `${speaker.provider}/${speaker.model}`,
      content,
      thinking: thinking.trim() || null,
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
