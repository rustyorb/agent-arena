import { postJson } from "@/lib/providers/http";
import type { SpeechModel, Voice } from "./engines";
import { getJson, rawSound, SpeechEngine } from "./types";

const MODELS: Omit<SpeechModel, "voices">[] = [
  { id: "eleven_v4_turbo", name: "Eleven v4 Turbo", perMillion: 40, maxChars: 10_000 },
  { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5", perMillion: 40, maxChars: 40_000 },
  { id: "eleven_v3_conversational", name: "Eleven v3 Conversational", perMillion: 40, maxChars: 5_000 },
  { id: "eleven_v4", name: "Eleven v4", perMillion: 80, maxChars: 10_000 },
  { id: "eleven_v3", name: "Eleven v3", perMillion: 80, maxChars: 5_000 },
  { id: "eleven_multilingual_v2", name: "Eleven Multilingual v2", perMillion: 80, maxChars: 10_000 },
];

const root = (url: string) => url.replace(/\/v\d+$/, "");

export const elevenlabs: SpeechEngine = {
  async models({ url, key = "" }) {
    const { voices } = await getJson("ElevenLabs", `${root(url)}/v2/voices?page_size=100`, { "xi-api-key": key });
    const mine = voices.map((v: any): Voice => ({
      id: v.voice_id, name: v.name, note: [v.labels?.accent, v.labels?.gender].filter(Boolean).join(" ") || undefined,
    }));
    return MODELS.map((m) => ({ ...m, voices: mine }));
  },

  async say({ model, voice, text, signal }, { url, key = "" }) {
    const res = await postJson(
      "ElevenLabs",
      `${root(url)}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=pcm_24000`,
      { "xi-api-key": key },
      { text, model_id: model },
      { signal }
    );
    return rawSound(await res.arrayBuffer(), res.headers.get("content-type") ?? "");
  },
};
