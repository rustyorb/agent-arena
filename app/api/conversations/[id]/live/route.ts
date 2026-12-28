import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import type { RunEvent } from "@/lib/run-state";
import { stateOf, subscribe } from "@/lib/runner";

// GET /api/conversations/:id/live
// Server-sent RunEvents for as long as the page is open. Starts with the full
// state, including whatever the current speaker has said so far.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A 404 stops the browser from reconnecting forever
  if (!(await prisma.conversation.count({ where: { id } }))) return new Response("Conversation not found", { status: 404 });
  const encoder = new TextEncoder();
  let close = () => {};

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: RunEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      // Hold events back until the state is out, so nothing arrives before it
      const early: RunEvent[] = [];
      let ready = false;
      const unsubscribe = subscribe(id, (event) => (ready ? send(event) : early.push(event)));
      const ping = setInterval(() => controller.enqueue(encoder.encode(": still here\n\n")), 20_000);
      close = () => {
        clearInterval(ping);
        unsubscribe();
      };
      request.signal.addEventListener("abort", close);
      try {
        // Taken after subscribing, so it already contains the early text events
        const state = await stateOf(id);
        send({ type: "state", data: state });
        early.filter((e) => e.type !== "content" && e.type !== "thinking" && e.type !== "state").forEach(send);
        ready = true;
      } catch {
        close();
        controller.close();
      }
    },
    cancel: () => close(),
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
