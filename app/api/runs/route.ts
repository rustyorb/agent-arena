import { NextRequest, NextResponse } from "next/server";
import { activeRuns, offerKeys } from "@/lib/runner";

// GET /api/runs: every chat that is going, paused, waiting or scheduled
export async function GET() {
  return NextResponse.json(await activeRuns());
}

// POST /api/runs
// Body: { apiKeys, apiUrls? }. Hands over keys for chats that lost theirs in a restart.
export async function POST(request: NextRequest) {
  const { apiKeys = {}, apiUrls = {} } = await request.json();
  await offerKeys(apiKeys, apiUrls);
  return NextResponse.json({ ok: true });
}
