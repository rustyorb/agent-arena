import { dropping, postJson } from "@/lib/providers/http";
import type { SpeechModel } from "./engines";
import { getJson, rawSound, SpeechEngine } from "./types";

const VOICES =
  "Zephyr Bright,Puck Upbeat,Charon Informative,Kore Firm,Fenrir Excitable,Leda Youthful,Orus Firm,Aoede Breezy,Callirrhoe Easy-going,Autonoe Bright,Enceladus Breathy,Iapetus Clear,Umbriel Easy-going,Algieba Smooth,Despina Smooth,Erinome Clear,Algenib Gravelly,Rasalgethi Informative,Laomedeia Upbeat,Achernar Soft,Alnilam Firm,Schedar Even,Gacrux Mature,Pulcherrima Forward,Achird Friendly,Zubenelgenubi Casual,Vindemiatrix Gentle,Sadachbia Lively,Sadaltager Knowledgeable,Sulafat Warm"
    .split(",")
    .map((v) => v.split(" "))
    .map(([id, note]) => ({ id, name: id, note: note.toLowerCase() }));

// Dollars per million tokens from 2027-01-01, which is double what it was
const priceOf = (model: string) => ({ read: 1, made: /lite/.test(model) ? 12 : 18 });
// Sound is 25 tokens a second, so 1,500 for the minute a thousand characters take
const perMillion = (model: string) => priceOf(model).read / 4 + priceOf(model).made * 1.5;

// The address from Settings is the one for chatting
const root = (url: string) => url.replace(/\/openai$/, "");

export const gemini: SpeechEngine = {
  async models({ url, key = "" }) {
    const { models } = await getJson("Gemini", `${root(url)}/models?pageSize=1000`, { "x-goog-api-key": key });
    return models
      .map((m: any) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName }))
      .filter((m: { id: string }) => /^gemini-(3\.[89]|[4-9]).*-tts/.test(m.id))
      .map((m: { id: string; name: string }): SpeechModel => ({ ...m, perMillion: perMillion(m.id), voices: VOICES }));
  },

  async say({ model, voice, text, signal }, { url, key = "" }) {
    const res = await postJson(
      "Gemini",
      `${root(url)}/interactions`,
      { "x-goog-api-key": key },
      {
        model,
        store: false, // otherwise Google keeps the text
        input: [{ type: "user_input", content: [{ type: "text", text }] }],
        response_format: { type: "audio", mime_type: "audio/l16", sample_rate: 24000 },
        generation_config: { speech_config: [{ voice }] },
      },
      { signal, fallbacks: dropping("store") }
    );
    const { steps = [], usage } = await res.json();
    const audio = steps
      .filter((s: any) => s.type === "model_output")
      .flatMap((s: any) => s.content ?? [])
      .findLast((c: any) => c.type === "audio");
    if (!audio?.data) throw new Error("Gemini sent no sound");
    const price = priceOf(model);
    return {
      ...rawSound(new Uint8Array(Buffer.from(audio.data, "base64")).buffer, audio.mime_type ?? ""),
      costUsd: usage && ((usage.total_input_tokens ?? 0) * price.read + (usage.total_output_tokens ?? 0) * price.made) / 1e6,
    };
  },
};
