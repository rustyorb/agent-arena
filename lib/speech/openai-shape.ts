// OpenAI's /audio/speech, which OpenRouter, Venice, NanoGPT, Kokoro-FastAPI and
// most servers people run at home speak too. They differ in how they list
// their voices.
import { postJson } from "@/lib/providers/http";
import { engineInfo, nameVoice, SpeechModel } from "./engines";
import { Access, bearer, getJson, rawSound, SpeechEngine } from "./types";
import { readWav } from "./wav";

interface Dialect {
  models(name: string, access: Access): Promise<SpeechModel[]>;
  // WAV says its own sample rate, so it's asked for wherever it's on offer
  format: "pcm" | "wav";
  extra?: Record<string, unknown>;
}

// Fewer than two voices can't tell two people apart
const usable = (models: SpeechModel[]) => models.filter((m) => m.voices.length > 1);

const DIALECTS: Record<string, Dialect> = {
  openrouter: {
    format: "pcm", // the only one all of them have
    async models(name, { url, key }) {
      const [speech, priced] = await Promise.all([
        getJson(name, `${url}/audio/speech/models`, bearer(key)),
        getJson(name, `${url}/models?output_modalities=speech`, bearer(key)),
      ]);
      const prices = new Map<string, any>(priced.data.map((m: any) => [m.id, m.pricing]));
      return usable(
        speech.data
          // Billed by the second, which nobody can know before it's made
          .filter((m: any) => !(Number(prices.get(m.id)?.completion) > 0.0001))
          .map((m: any): SpeechModel => ({
            id: m.id,
            name: m.name ?? m.id,
            perMillion: openRouterPrice(m.id, prices.get(m.id)),
            maxChars: m.input_modalities?.find((x: any) => x.type === "text")?.max_characters,
            voices: (m.output_modalities?.[0]?.supported_parameters?.voice?.values ?? []).map(nameVoice),
          }))
      );
    },
  },
  venice: {
    format: "wav",
    async models(name, { url, key }) {
      const { data } = await getJson(name, `${url}/models?type=tts`, bearer(key));
      return usable(
        data
          .filter(({ model_spec: m }: any) => m.supported_formats?.includes("wav"))
          .map(({ id, model_spec: m }: any): SpeechModel => ({
            id, name: m.name ?? id, perMillion: m.pricing?.input?.usd ?? null, maxChars: 4096, voices: (m.voices ?? []).map(nameVoice),
          }))
      );
    },
  },
  nanogpt: {
    format: "wav",
    async models(name, { url, key }) {
      const { data } = await getJson(name, `${url}/audio-models?type=tts`, bearer(key));
      return usable(
        data
          // These two only make MP3, and OpenAI's stop on 2027-01-06
          .filter((m: any) => m.category === "audio_tts" && !/^elevenlabs-(turbo-v2\.5|v3)$|^tts-1|^gpt-4o-mini-tts/i.test(m.id))
          .map((m: any): SpeechModel => ({
            id: m.id,
            name: m.name ?? m.id,
            perMillion: m.pricing?.per_thousand_chars && !m.pricing.per_generation ? m.pricing.per_thousand_chars * 1000 : null,
            maxChars: m.supported_parameters?.max_chars,
            voices: (m.supported_parameters?.voices ?? []).filter((v: unknown) => typeof v === "string").map(nameVoice),
          }))
      );
    },
  },
  kokoro: {
    format: "pcm",
    extra: { stream: false },
    models: async (name, access) => [{ id: "kokoro", name: "Kokoro", perMillion: 0, voices: await listed(name, access) }],
  },
  "own-speech": {
    format: "wav",
    extra: { stream: false },
    async models(name, access) {
      const [{ data }, voices] = await Promise.all([
        getJson(name, `${access.url}/models`, bearer(access.key)),
        listed(name, access).catch(() => []),
      ]);
      // Servers that don't list their voices mostly answer to OpenAI's names
      const known = voices.length ? voices : ["alloy", "echo", "fable", "onyx", "nova", "shimmer"].map(nameVoice);
      return (data ?? []).map((m: any): SpeechModel => ({ id: m.id, name: m.name ?? m.id, perMillion: null, voices: known }));
    },
  },
};

// Older versions list plain names
async function listed(name: string, { url, key }: Access) {
  const { voices } = await getJson(name, `${url}/audio/voices`, bearer(key));
  return (voices ?? []).map((v: any) => nameVoice(typeof v === "string" ? v : v.id));
}

// Most charge by the character. Google's charge by the token: a minute of
// sound is a thousand characters in and 1,500 tokens out.
function openRouterPrice(id: string, price?: { prompt: string; completion: string }): number | null {
  if (!price) return null;
  const read = Number(price.prompt) * 1e6;
  const made = Number(price.completion) * 1e6;
  if (made === 0) return read;
  return id.startsWith("google/") ? read / 4 + made * 1.5 : null;
}

export const openaiShape = (id: string): SpeechEngine => {
  const { name } = engineInfo(id)!;
  const dialect = DIALECTS[id];
  return {
    models: (access) => dialect.models(name, access),
    async say({ model, voice, text, signal }, { url, key }) {
      const res = await postJson(
        name,
        `${url}/audio/speech`,
        bearer(key),
        { model, input: text, voice, response_format: dialect.format, ...dialect.extra },
        {
          signal,
          fallbacks: [
            { match: /format|wav/i, apply: (body) => { body.response_format = body.response_format === "wav" ? "pcm" : "wav"; } },
            { match: /stream/i, apply: (body) => { delete body.stream; } },
          ],
        }
      );
      const type = res.headers.get("content-type") ?? "";
      const body = await res.arrayBuffer();
      if (Buffer.from(body, 0, Math.min(4, body.byteLength)).toString("latin1") === "RIFF") return readWav(Buffer.from(body));
      if (/json|text|mpeg|mp3|ogg|opus|flac|aac/i.test(type)) {
        throw new Error(`${name} can't give ${model} as plain sound (it sent ${type.split(";")[0]}). Pick another model.`);
      }
      return rawSound(body, type, model.startsWith("heygen/") ? 44_100 : undefined);
    },
  };
};
