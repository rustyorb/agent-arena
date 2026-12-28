// What this browser knows about speech: which services are set up, and who
// reads for people without a voice of their own.
import { ENGINES, EngineInfo, SpeechChoice, SpeechModel } from "./engines";

const stored = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
};

export const speechChoice = () => stored<SpeechChoice | null>("agent-arena-speech", null);
export const saveSpeechChoice = (choice: SpeechChoice | null) => localStorage.setItem("agent-arena-speech", JSON.stringify(choice));

// Keys and addresses of the speech services, and of nothing else
export function speechAccess() {
  const pick = (all: Record<string, string>) => Object.fromEntries(ENGINES.flatMap(({ id }) => (all[id] ? [[id, all[id]]] : [])));
  return { apiKeys: pick(stored("agent-arena-keys", {})), apiUrls: pick(stored("agent-arena-urls", {})) };
}

// The ones that don't need a key count once they've been tested, which saves
// their address
export function readyEngines(): EngineInfo[] {
  const { apiKeys, apiUrls } = speechAccess();
  return ENGINES.filter((e) => (e.key === "required" ? apiKeys[e.id] : apiUrls[e.id]));
}

export async function postSpeech(url: string, body: object, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...speechAccess(), ...body }), signal,
  });
  if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => null))?.error || "The server did not answer"), { status: res.status });
  return res;
}

export const fetchModels = async (engine: string): Promise<SpeechModel[]> =>
  (await (await postSpeech("/api/voices", { engine })).json()).models;
