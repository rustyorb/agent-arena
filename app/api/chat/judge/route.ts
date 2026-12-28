import { NextRequest, NextResponse } from "next/server";
import { runJudge } from "@/lib/judge";
import { TurnRefused } from "@/lib/turn";

// POST /api/chat/judge
// Body: { conversationId, apiKeys, apiUrls?, final?: boolean }
export async function POST(request: NextRequest) {
  try {
    return NextResponse.json(await runJudge(await request.json()));
  } catch (error) {
    const status = error instanceof TurnRefused ? error.status : 500;
    if (status === 500) console.error("Judge error:", error);
    return NextResponse.json({ error: (error as Error).message || "Judge round failed" }, { status });
  }
}
