import { NextRequest, NextResponse } from "next/server";
import { collectText, EFFORTS, resolveProvider, ChatMessage } from "@/lib/providers";
import { speak } from "@/lib/speak";
import { askForJson, object, oneOf, pick, someWords, text, words } from "@/lib/ask-json";
import { FIELDS, WRITABLE, WritableField, writingPrompt } from "@/lib/persona-writer";

// `looseness` and `care` are the temperature and the effort. Under those names, a
// provider would take a complaint about the schema for one about the settings.
const PERSONA = object({
  name: text("Short and memorable"),
  avatar: text("Exactly one emoji"),
  systemPrompt: text("2-4 sentences, in second person"),
  position: text("Short debate stance, or empty"),
  looseness: { type: "number" },
  care: oneOf(...EFFORTS),
});

// POST /api/personas/generate — Persona Forge
// Generates persona fields with AI. Three modes:
//   - seed provided: invent the persona from the seed concept
//   - existing fields provided: keep them, fill in the rest
//   - neither: full willy-nilly random persona
// Or, with `field`, writes just that one: from the other fields if it is empty,
// or building on what it says now. Answers { value }.
// Body: { field?, seed?, existing?: { name?, avatar?, systemPrompt?, position? }, provider, model, apiKeys, apiUrls? }
export async function POST(request: NextRequest) {
  const body = await request.json();
  const { seed, existing = {}, provider: providerId, model, apiKeys = {}, apiUrls = {} } = body;

  if (!providerId || !model) {
    return NextResponse.json({ error: "Missing provider or model" }, { status: 400 });
  }

  const provider = resolveProvider(providerId, apiUrls[providerId]);
  if (!provider) {
    return NextResponse.json({ error: `Unknown provider: ${providerId}` }, { status: 400 });
  }

  if (body.field) {
    if (!WRITABLE.includes(body.field)) {
      return NextResponse.json({ error: `Can't write ${body.field}` }, { status: 400 });
    }
    const { system, user } = writingPrompt(body.field, existing);
    try {
      const answer = await collectText(
        speak(
          provider,
          { model, messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 1.0, maxTokens: 700 },
          apiKeys[providerId]
        )
      );
      const value = FIELDS[body.field as WritableField].read(answer);
      if (value === undefined) throw new Error("The model answered with something else. Try again, or pick another model.");
      return NextResponse.json({ value });
    } catch (error) {
      console.error("Field generation error:", error);
      return NextResponse.json({ error: (error as Error).message }, { status: 500 });
    }
  }

  const locked = Object.entries(existing)
    .filter(([, v]) => typeof v === "string" && v.trim() !== "")
    .map(([k, v]) => `- ${k}: ${JSON.stringify(v)}`)
    .join("\n");

  const systemPrompt = `You are the Persona Forge: a designer of vivid AI debate personas for a multi-agent conversation arena. Personas you create will argue, debate, and banter with each other.

Respond with ONLY a JSON object, no other text:
{"name":"short memorable name","avatar":"exactly one emoji","systemPrompt":"2-4 sentences written in second person ('You are ...') defining personality, speaking style, and quirks","position":"short debate stance, or empty","looseness":0.9,"care":"low"}

Rules:
- looseness is a number between 0.0 and 2.0 matching how wild the persona is
- systemPrompt must make the persona entertaining and DISTINCT — strong voice, strong opinions
- avatar must be a single emoji character
- care is how hard they think before speaking: low, medium, high or max`;

  let userContent: string;
  if (seed && seed.trim()) {
    userContent = `Forge a persona from this seed concept: "${seed.trim()}"`;
  } else if (locked) {
    userContent = `Forge a persona. The user already filled in these fields — keep them EXACTLY as given and design the remaining fields to match:\n${locked}`;
  } else {
    userContent =
      "Forge a completely unexpected persona. No constraints. Go willy-nilly: surprise me with something wildly creative that would be hilarious or fascinating in a debate arena.";
  }
  // Seed + partial form: seed drives, form constrains
  if (seed && seed.trim() && locked) {
    userContent += `\n\nThe user also pre-filled these fields — keep them EXACTLY as given:\n${locked}`;
  }

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userContent },
  ];

  try {
    const { value: persona } = await askForJson(
      provider,
      { model, messages, temperature: 1.0, maxTokens: 1024, format: { name: "persona", schema: PERSONA } },
      apiKeys[providerId],
      // Locked fields always win over what the model returned
      (made) => ({
        name: existing.name?.trim() || words(made.name, "name") || "Unnamed",
        avatar: existing.avatar?.trim() || words(made.avatar, "avatar") || "🎭",
        systemPrompt: existing.systemPrompt?.trim() || someWords(made.systemPrompt, "systemPrompt"),
        position: existing.position?.trim() || words(made.position ?? "", "position"),
        temperature: Math.min(2, Math.max(0, Number(made.looseness ?? 0.9) || 0)),
        effort: pick(made.care ?? "low", EFFORTS, "care"),
      })
    );

    return NextResponse.json(persona);
  } catch (error) {
    console.error("Persona generation error:", error);
    return NextResponse.json(
      { error: (error as Error).message || "Generation failed" },
      { status: 500 }
    );
  }
}
