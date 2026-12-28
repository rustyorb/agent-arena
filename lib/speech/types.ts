import type { SpeechModel } from "./engines";
import type { Sound } from "./wav";

// Whose key goes to which address, for one engine
export interface Access {
  url: string;
  key?: string;
}

export interface Say {
  model: string;
  voice: string;
  text: string; // already cleaned, and no longer than the model takes
  signal: AbortSignal;
}

export interface SpeechEngine {
  // The voices it has, by model. Fails when the key or the address is wrong.
  models(access: Access): Promise<SpeechModel[]>;
  // `costUsd` is for engines that say what they used. The others are counted
  // by the character.
  say(what: Say, access: Access): Promise<Sound & { costUsd?: number }>;
}

export const bearer = (key?: string): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});

export async function getJson(name: string, url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (res.ok) return res.json();
  // Google answers a wrong key with a 400
  const refused = res.status === 401 || res.status === 403 || /api key/i.test(await res.text().catch(() => ""));
  throw new Error(refused ? `${name} did not accept that key` : `${name} answered with an error (${res.status})`);
}

// Raw samples say how fast they go in the content type, or not at all
export function rawSound(body: ArrayBuffer, contentType: string, usualRate = 24_000): Sound {
  const number = (name: string) => Number(new RegExp(`${name}=(\\d+)`).exec(contentType)?.[1]);
  return { pcm: Buffer.from(body), rate: number("rate") || usualRate, channels: number("channels") || 1 };
}
