import { Readable } from "node:stream";
import { NextRequest } from "next/server";
import { SpeechRefused } from "@/lib/speech/clips";
import { openPodcast } from "@/lib/speech/podcast";

// GET /api/conversations/:id/podcast/file → the finished podcast, as a WAV
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const podcast = await openPodcast((await params).id);
    if (!podcast) return new Response("There is no finished podcast of this chat", { status: 404 });
    const name = encodeURIComponent(podcast.name.replace(/[\\/:*?"<>|]/g, "-")).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(Readable.toWeb(Readable.from(podcast.sound, { objectMode: false })) as ReadableStream, {
      headers: {
        "Content-Type": "audio/wav",
        "Content-Disposition": `attachment; filename="podcast.wav"; filename*=UTF-8''${name}`,
      },
    });
  } catch (error) {
    if (error instanceof SpeechRefused) return new Response(error.message, { status: error.status });
    throw error;
  }
}
