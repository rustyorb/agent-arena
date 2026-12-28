import { NextRequest, NextResponse } from "next/server";
import { resolveProvider } from "@/lib/providers";
import { modelsOf, whyNot } from "@/lib/speech";

// POST /api/voices, because the key goes in the body
// Body: { engine, apiKeys?, apiUrls?, test? } → { models }
// The models a speech service has, with their voices and prices. `test` also
// checks the key, and asks again rather than answering from memory.
export async function POST(request: NextRequest) {
  const { engine, test, ...settings } = await request.json();
  try {
    const models = await modelsOf(engine, settings, Boolean(test));
    // Some show their voices to anyone, so that proved nothing about the key
    const provider = test && ["openrouter", "venice", "nanogpt"].includes(engine) && resolveProvider(engine, settings.apiUrls?.[engine]);
    if (provider && !(await provider.validateKey(settings.apiKeys?.[engine] ?? ""))) throw new Error(`${provider.name} did not accept that key`);
    return NextResponse.json({ models });
  } catch (error) {
    return NextResponse.json({ error: whyNot(error) }, { status: 502 });
  }
}
