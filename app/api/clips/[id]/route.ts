import { readFile } from "node:fs/promises";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { clipFile } from "@/lib/speech/clips";

// GET /api/clips/:id → a WAV
// Only ids that are in the database, so no request ever names a file
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const clip = await prisma.clip.findUnique({ where: { id: (await params).id } });
  const sound = clip && (await readFile(clipFile(clip.id)).catch(() => null));
  if (!sound) return new Response("Clip not found", { status: 404 });
  return new Response(new Uint8Array(sound), { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, max-age=86400" } });
}
