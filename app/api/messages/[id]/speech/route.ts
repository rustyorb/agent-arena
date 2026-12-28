import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { chatChanged } from "@/lib/runner";
import { BrokeOff, whyNot } from "@/lib/speech";
import { castVoices, makeClip, SpeechRefused } from "@/lib/speech/clips";
import { cleanForSpeech } from "@/lib/speech/text";

// POST /api/messages/:id/speech
// Body: { speech?: { engine, model }, apiKeys?, apiUrls? } → { clip: { id, seconds } | null }
// Has a message read aloud, or finds the reading from before. The sound is at
// /api/clips/:id. null means there's nothing in it to say.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { speech = null, ...settings } = await request.json();
  const found = await prisma.message.findUnique({ where: { id }, include: { conversation: true } });
  if (!found) return NextResponse.json({ error: "That message is gone" }, { status: 404 });
  if (!cleanForSpeech(found.content)) return NextResponse.json({ clip: null });
  const { conversation, ...message } = found;
  try {
    const voice = (await castVoices(conversation, [message.personaId], speech, settings))[message.personaId];
    if (!voice) return NextResponse.json({ error: "Nobody has been chosen to read aloud" }, { status: 400 });
    const asked = Date.now();
    const clip = await makeClip(conversation, message, voice, settings);
    if (clip.costUsd !== 0 && clip.createdAt.getTime() >= asked) chatChanged(conversation.id); // the chat costs more now
    return NextResponse.json({ clip: { id: clip.id, seconds: clip.seconds } });
  } catch (error) {
    if (error instanceof BrokeOff && error.costUsd) chatChanged(conversation.id);
    return NextResponse.json({ error: whyNot(error) }, { status: error instanceof SpeechRefused ? error.status : 502 });
  }
}
