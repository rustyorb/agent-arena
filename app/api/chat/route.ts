import { NextRequest } from "next/server";
import { runTurn, TurnRefused } from "@/lib/turn";

// POST /api/chat
// Executes the next turn of a conversation.
// Body: { conversationId, apiKeys: Record<providerId, string>, apiUrls?: Record<providerId, string>,
//         whisper?: { personaId, note }, conductor?: Partial<ConductorSettings> }
// Streams SSE events: { type: 'persona' | 'thinking' | 'content' | 'done' | 'error', data }
export async function POST(request: NextRequest) {
  const body = await request.json();
  if (!body.conversationId) return new Response("Missing conversationId", { status: 400 });

  // Stop paying for a turn nobody is waiting for
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());

  const turn = runTurn({
    conversationId: body.conversationId,
    apiKeys: body.apiKeys,
    apiUrls: body.apiUrls,
    conductor: body.conductor,
    whisper: body.whisper,
    signal: abort.signal,
  });

  // Run up to the first event before answering, so a bad request gets a status
  let first;
  try {
    first = await turn.next();
  } catch (error) {
    if (error instanceof TurnRefused) return new Response(error.message, { status: error.status });
    throw error;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      try {
        if (!first.done) send(first.value);
        for await (const event of turn) send(event);
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error("Chat error:", error);
          send({ type: "error", data: (error as Error).message || "Turn failed" });
        }
      }
      if (!abort.signal.aborted) controller.close();
    },
    cancel: () => abort.abort(),
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
