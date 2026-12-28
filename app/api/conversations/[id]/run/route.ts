import { NextRequest, NextResponse } from "next/server";
import { command } from "@/lib/runner";
import { TurnRefused } from "@/lib/turn";

// POST /api/conversations/:id/run
// Body: a RunCommand, plus apiKeys, apiUrls and conductor for the ones that
// make somebody talk. Answers with the new state.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { apiKeys, apiUrls, conductor, ...cmd } = await request.json();
  try {
    return NextResponse.json(await command(id, cmd, { apiKeys, apiUrls, conductor }));
  } catch (error) {
    const status = error instanceof TurnRefused ? error.status : 500;
    if (status === 500) console.error("Run error:", error);
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
