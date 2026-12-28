import { NextRequest } from "next/server";
import { chatChanged, claim, release } from "@/lib/runner";
import { runTurn, TurnRefused } from "@/lib/turn";

// POST /api/chat
// Executes the next turn of a conversation.
// Body: { conversationId, apiKeys: Record<providerId, string>, apiUrls?: Record<providerId, string>,
//         whispers?: Record<personaId, note>, nextSpeakerId?, conductor?: Partial<ConductorSettings> }
// The app itself drives chats through /api/conversations/[id]/run. This is the
// bare version, for scripts.
// Streams SSE events: { type: 'persona' | 'thinking' | 'content' | 'done' | 'error', data }
export async function POST(request: NextRequest) {
  const body = await request.json();
  if (!body.conversationId) return new Response("Missing conversationId", { status: 400 });

  const abort = claim(body.conversationId);
  if (!abort) return new Response("Someone is already talking in this chat", { status: 409 });
  const letGo = () => {
    chatChanged(body.conversationId);
    release(body.conversationId);
  };

  // Stop paying for a turn nobody is waiting for
  request.signal.addEventListener("abort", () => abort.abort());

  const turn = runTurn({
    conversationId: body.conversationId,
    apiKeys: body.apiKeys,
    apiUrls: body.apiUrls,
    conductor: body.conductor,
    whispers: body.whispers,
    nextSpeakerId: body.nextSpeakerId,
    signal: abort.signal,
  });

  // Run up to the first event before answering, so a bad request gets a status
  let first;
  try {
    first = await turn.next();
  } catch (error) {
    letGo();
    if (error instanceof TurnRefused) return new Response(error.message, { status: error.status });
    throw error;
  }

  const encoder = new TextEncoder();
  let left = false; // the caller hung up, so there's nobody to answer
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      try {
        if (!first.done) send(first.value);
        for await (const event of turn) send(event);
      } catch (error) {
        if (abort.signal.aborted) {
          if (!left) send({ type: "error", data: "Stopped" });
        } else {
          console.error("Chat error:", error);
          send({ type: "error", data: (error as Error).message || "Turn failed" });
        }
      } finally {
        letGo();
      }
      if (!left) controller.close();
    },
    cancel: () => {
      left = true;
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
