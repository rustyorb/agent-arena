import { NextRequest, NextResponse } from "next/server";
import { offerKeys } from "@/lib/runner";

// POST /api/runs
// Body: { apiKeys }. Hands over keys for chats that lost theirs in a restart.
export async function POST(request: NextRequest) {
  const { apiKeys = {} } = await request.json();
  await offerKeys(apiKeys);
  return NextResponse.json({ ok: true });
}
