import { postJson } from "@/lib/providers/http";
import { bearer, getJson, rawSound, SpeechEngine } from "./types";

export const xai: SpeechEngine = {
  async models({ url, key }) {
    const { voices } = await getJson("X.AI", `${url}/tts/voices`, bearer(key));
    return [{
      id: "grok-tts", name: "Grok", perMillion: 15, maxChars: 60_000,
      voices: voices.map((v: any) => ({ id: v.voice_id, name: v.name })),
    }];
  },

  async say({ voice, text, signal }, { url, key }) {
    const res = await postJson(
      "X.AI",
      `${url}/tts`,
      bearer(key),
      { text, voice_id: voice, language: "auto", output_format: { codec: "pcm", sample_rate: 24000 } },
      { signal }
    );
    return rawSound(await res.arrayBuffer(), res.headers.get("content-type") ?? "");
  },
};
