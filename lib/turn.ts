import { prisma } from "@/lib/db";
import { ConductorSettings, resolveConductor } from "@/lib/conductor";
import { TurnManager, TurnManagerConfig } from "@/lib/orchestrator/turn-manager";
import { NARRATOR_ID } from "@/lib/outsiders";
import { costOf, dollars, estimateTokens, Price, Usage } from "@/lib/pricing";
import { ChatEvent, resolveProvider, toEffort } from "@/lib/providers";
import { thinkingTokenBudget } from "@/lib/providers/http";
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
  | { type: "done"; data: { personaId: string; content: string; costUsd: number | null } };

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
  const reply = effort === "low" ? speaker.maxTokens : thinkingTokenBudget({ effort, maxTokens: speaker.maxTokens });
  const room = Math.max(1000, window * 0.9 - reply - estimateTokens(speaker.systemPrompt + conductor.styleSuffix));
  const { messages, instruction } = turnManager.buildPrompt(speaker, room);

  // The budget is checked against what this turn costs before a word comes
  // back, so the most it can overshoot is one reply.
  if (conversation.budgetUsd > 0) {
    const spent = conversation.messages.reduce((sum, m) => sum + (m.costUsd ?? 0), 0);
    const prompt = messages.reduce((n, m) => n + estimateTokens(m.content), 0);
    const ahead = costOf(speaker.provider, speaker.model, { input: prompt, cached: 0, cacheWrite: 0, output: 0 }, facts.price) ?? 0;
    if (spent + ahead > conversation.budgetUsd) {
      throw new TurnRefused(`This chat has reached its ${dollars(conversation.budgetUsd)} budget. Raise it in the members panel to go on.`, 402);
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
  // to hear what it missed. If its last message isn't the one we remember, the
  // chat was changed behind its back.
  const spoken = conversation.messages.filter((m) => !m.isJudge);
  const lastOwn = spoken.findLastIndex((m) => m.personaId === speaker.id);
  const session = isAgent(speaker.provider)
    ? await prisma.agentSession.findUnique({ where: { conversationId_personaId: { conversationId, personaId: speaker.id } } })
    : null;
  const resumable = session && lastOwn >= 0 && spoken[lastOwn].id === session.lastMessageId;
  let sessionId = "";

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
          ? { id: session.sessionId, sinceLast: spoken.slice(lastOwn + 1).map((m) => (m.personaId === NARRATOR_ID ? `[Scene: ${m.content}]` : `${m.personaName}: ${m.content}`)).join("\n\n") }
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
    const now = { sessionId, lastMessageId: saved.id };
    await prisma.agentSession.upsert({
      where: { conversationId_personaId: { conversationId, personaId: speaker.id } },
      create: { conversationId, personaId: speaker.id, ...now },
      update: now,
    });
  }
  yield { type: "done", data: { personaId: speaker.id, content, costUsd: bill.costUsd } };
}
