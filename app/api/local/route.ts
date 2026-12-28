import { NextRequest, NextResponse } from "next/server";
import { resolveProvider } from "@/lib/providers";
import { LOCAL_SERVERS } from "@/lib/local-models";
import { lookAt } from "@/lib/providers/local";

// POST /api/local: what Ollama and LM Studio have, and what each model can do.
// Only looks; never loads, pulls or removes anything. Body: { apiUrls? }
export async function POST(request: NextRequest) {
  const { apiUrls = {} } = await request.json().catch(() => ({}));
  const servers = await Promise.all(
    LOCAL_SERVERS.map(async (id) => [id, await lookAt(id, resolveProvider(id, apiUrls[id])!.baseUrl)])
  );
  return NextResponse.json(Object.fromEntries(servers));
}
