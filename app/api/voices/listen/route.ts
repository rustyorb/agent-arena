import { NextRequest, NextResponse } from "next/server";
import { voiceOver, whyNot } from "@/lib/speech";
import { parseVoice } from "@/lib/speech/engines";
import { cleanForSpeech } from "@/lib/speech/text";
import { wavHeader } from "@/lib/speech/wav";

// POST /api/voices/listen
// Body: { voice: VoiceRef, text, apiKeys?, apiUrls? } → a WAV, to try a voice out
export async function POST(request: NextRequest) {
  const { voice, text, ...settings } = await request.json();
  const ref = parseVoice(voice);
  const words = cleanForSpeech(String(text ?? "").slice(0, 300));
  if (!ref || !words) return NextResponse.json({ error: "Pick a voice first" }, { status: 400 });
  try {
    const { pcm } = await voiceOver(ref, words, settings);
    return new Response(new Uint8Array(Buffer.concat([wavHeader(pcm.length), pcm])), { headers: { "Content-Type": "audio/wav" } });
  } catch (error) {
    return NextResponse.json({ error: whyNot(error) }, { status: 502 });
  }
}
