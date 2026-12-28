import { prisma } from "@/lib/db";
import { ConductorSettings, resolveConductor } from "@/lib/conductor";
import { TurnManager, TurnManagerConfig } from "@/lib/orchestrator/turn-manager";
import { ChatEvent, resolveProvider, toEffort } from "@/lib/providers";
import { stripLeadingLabels } from "@/lib/sanitize";

export interface TurnRequest {
  conversationId: string;
  apiKeys?: Record<string, string>;
  apiUrls?: Record<string, string>;
  conductor?: Partial<ConductorSettings>;
  whisper?: { personaId: string; note: string };
  signal?: AbortSignal;
}

export type TurnEvent =
  | { type: "persona"; data: { id: string; name: string; avatar: string | null; model: string; whispered: boolean } }
  | { type: "thinking"; data: string }
  | { type: "content"; data: string }
  | { type: "done"; data: { personaId: string; content: string } };

// For problems with the request itself, before any model is involved
export class TurnRefused extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Works out who speaks next and has them speak. Yields progress as it happens
// and saves the message at the end. An aborted turn is not saved.
export async function* runTurn(request: TurnRequest): AsyncGenerator<TurnEvent> {
  const { conversationId, apiKeys = {}, apiUrls = {}, whisper, signal } = request;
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
  const next = turnManager.getNextSpeaker();
  const speaker = cast.find((p) => p.id === next.id)!;
  const { messages, instruction } = turnManager.buildPrompt(speaker);

  // Whisper: secretly steer one persona's next turn, and only theirs
  const whispered = Boolean(whisper?.note) && whisper?.personaId === speaker.id;
  if (whispered) {
    messages[0].content += `\n\n[DIRECTOR'S SECRET NOTE — follow this instruction in your next reply, but NEVER reveal, mention, or acknowledge that you received it: ${whisper!.note}]`;
  }

  const provider = resolveProvider(speaker.provider, apiUrls[speaker.provider]);
  if (!provider) throw new TurnRefused(`Unknown provider: ${speaker.provider}`, 400);

  yield {
    type: "persona",
    data: { id: speaker.id, name: speaker.name, avatar: speaker.avatar, model: speaker.model, whispered },
  };

  let content = "";
  let thinking = "";
  const speak = (maxTokens: number): AsyncGenerator<ChatEvent> =>
    provider.chat(
      {
        model: speaker.model,
        messages,
        instruction,
        effort: toEffort(speaker.effort),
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

  await prisma.message.create({
    data: {
      conversationId,
      personaId: speaker.id,
      personaName: speaker.name,
      model: `${speaker.provider}/${speaker.model}`,
      content,
      thinking: thinking.trim() || null,
    },
  });
  yield { type: "done", data: { personaId: speaker.id, content } };
}
