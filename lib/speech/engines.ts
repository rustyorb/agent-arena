// The services that can read a line out loud, in the order Settings lists
// them. Safe to import in the browser. The ones that share an id with a
// provider in lib/providers/directory.ts also share its key and address.
import { DIRECTORY } from "@/lib/providers/directory";

export interface EngineInfo {
  id: string;
  name: string;
  url: string; // empty: the user has to give one
  key: "required" | "optional";
  model: string; // the one to start with, when it's on offer
  note: string;
  link?: string;
}

const shared = (id: string, model: string, note: string): EngineInfo => {
  const { name, url } = DIRECTORY.find((p) => p.id === id)!;
  return { id, name, url, key: "required", model, note };
};

export const ENGINES: EngineInfo[] = [
  shared("openrouter", "hexgrad/kokoro-82m", "The most voices under one key, from free to expensive."),
  {
    id: "kokoro", name: "Kokoro", url: "http://localhost:8880/v1", key: "optional", model: "kokoro",
    note: "Free, and nothing leaves this computer. You install it once.", link: "https://github.com/remsky/Kokoro-FastAPI#readme",
  },
  shared("venice", "tts-kokoro", "Cheap, with Kokoro’s voices and a few others."),
  shared("nanogpt", "Kokoro-82m", "Many voices, paid as you go."),
  shared("gemini", "gemini-3.8-flash-lite-tts", "Thirty voices that act a little."),
  shared("xai", "grok-tts", "Grok’s own voices."),
  {
    id: "elevenlabs", name: "ElevenLabs", url: "https://api.elevenlabs.io", key: "required", model: "eleven_v4_turbo",
    note: "Very lifelike, and costs more.",
  },
  {
    id: "own-speech", name: "My own server", url: "", key: "optional", model: "",
    note: "Any server that speaks OpenAI’s /audio/speech.",
  },
];

export const engineInfo = (id: string) => ENGINES.find((e) => e.id === id);

// A voice somebody was given. Kept as JSON in Persona.voice.
export interface VoiceRef {
  engine: string;
  model: string;
  voice: string;
}

// What people without a voice of their own speak with
export type SpeechChoice = Pick<VoiceRef, "engine" | "model">;

export function parseVoice(json: unknown): VoiceRef | null {
  try {
    const v = typeof json === "string" ? JSON.parse(json) : json;
    const ok = engineInfo(v?.engine) && typeof v.model === "string" && typeof v.voice === "string" && v.voice;
    return ok ? { engine: v.engine, model: v.model, voice: v.voice } : null;
  } catch {
    return null;
  }
}

// For the persona routes: what the page sent, checked, as the column wants it
export const voiceColumn = (value: unknown) => {
  const voice = parseVoice(value);
  return voice && JSON.stringify(voice);
};

export interface Voice {
  id: string;
  name: string;
  note?: string;
}

export interface SpeechModel {
  id: string;
  name: string;
  perMillion: number | null; // dollars per million characters, roughly. null = unknown
  maxChars?: number; // most it reads in one go
  voices: Voice[];
}

// A thousand characters is about a minute
export const CHARS_PER_MINUTE = 1000;

// Kokoro names its voices by accent, then man or woman: af_heart, bm_george
const ACCENTS: Record<string, string> = {
  a: "American", b: "British", e: "Spanish", f: "French", h: "Hindi", i: "Italian", j: "Japanese", p: "Brazilian", z: "Chinese",
};
export function nameVoice(id: string): Voice {
  const [, accent, sex, name] = /^([abefhijpz])([fm])_([a-z]+)$/.exec(id) ?? [];
  if (!name) return { id, name: id };
  return { id, name: name[0].toUpperCase() + name.slice(1), note: `${ACCENTS[accent]} ${sex === "f" ? "woman" : "man"}` };
}
