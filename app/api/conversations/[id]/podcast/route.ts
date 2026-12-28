import { NextRequest, NextResponse } from "next/server";
import { whyNot } from "@/lib/speech";
import { SpeechRefused } from "@/lib/speech/clips";
import { cancelPodcast, podcastState, quotePodcast, startPodcast } from "@/lib/speech/podcast";

type Context = { params: Promise<{ id: string }> };

// How far along it is, or null when there is none
export async function GET(request: NextRequest, { params }: Context) {
  return NextResponse.json(podcastState((await params).id));
}

// Body: { speech?: { engine, model }, apiKeys?, apiUrls?, quote? }
// With `quote`, only says how long it will be and what it will cost
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const { speech = null, quote, ...settings } = await request.json();
  try {
    return NextResponse.json(await (quote ? quotePodcast : startPodcast)(id, speech, settings));
  } catch (error) {
    return NextResponse.json({ error: whyNot(error) }, { status: error instanceof SpeechRefused ? error.status : 502 });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  cancelPodcast((await params).id);
  return NextResponse.json({ ok: true });
}
