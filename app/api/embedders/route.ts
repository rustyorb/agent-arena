import { NextRequest, NextResponse } from "next/server";
import { listEmbedders } from "@/lib/embed";

// POST /api/embedders
// Body: { apiUrls? }. The embedding models on Ollama and LM Studio, as "provider/model".
export async function POST(request: NextRequest) {
  const { apiUrls = {} } = await request.json();
  return NextResponse.json(await listEmbedders(apiUrls));
}
