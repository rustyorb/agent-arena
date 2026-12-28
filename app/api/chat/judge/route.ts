import { NextRequest, NextResponse } from "next/server";
import { runJudge } from "@/lib/judge";
import { chatChanged, claim, release } from "@/lib/runner";
import { TurnRefused } from "@/lib/turn";

// POST /api/chat/judge
// Body: { conversationId, apiKeys, apiUrls?, final?: boolean }
export async function POST(request: NextRequest) {
  const body = await request.json();
  const held = claim(body.conversationId);
  if (!held) return NextResponse.json({ error: "Someone is talking in this chat" }, { status: 409 });
  try {
    return NextResponse.json(await runJudge({ ...body, signal: held.signal }));
  } catch (error) {
    const status = error instanceof TurnRefused ? error.status : 500;
    if (status === 500) console.error("Judge error:", error);
    return NextResponse.json({ error: (error as Error).message || "Judge round failed" }, { status });
  } finally {
    chatChanged(body.conversationId);
    release(body.conversationId);
  }
}
