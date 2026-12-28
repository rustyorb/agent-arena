// What a model on Ollama or LM Studio can do, and how to say it. Safe to import
// in the browser. Anything the server didn't tell us stays undefined, and is
// then left out rather than guessed.
import type { ConnectedProvider } from "@/lib/connected-models";
import { providerName } from "@/lib/providers/directory";
import type { ModelFacts } from "@/lib/providers/listing";
import type { Model } from "@/lib/providers/types";

export const LOCAL_SERVERS = ["ollama", "lmstudio"] as const;
export type LocalServerId = (typeof LOCAL_SERVERS)[number];
export const isLocalServer = (id: string): id is LocalServerId => LOCAL_SERVERS.includes(id as LocalServerId);

export interface LocalModel extends ModelFacts {
  id: string;
  name: string;
  chats: boolean; // not one that only makes embeddings
  remote?: boolean; // listed by Ollama, but runs in its cloud
  sizeBytes?: number; // of the file, about what it takes up when loaded
  loaded?: boolean;
  spills?: boolean; // loaded, with a part outside graphics memory
}

export interface LocalServer {
  up: boolean;
  version?: string; // Ollama's
  graphicsBytes?: number; // of the computer it runs on, if that's this one
  models: LocalModel[];
}
export type LocalServers = Record<LocalServerId, LocalServer>;

type Thinks = ModelFacts["thinks"];
const isOff = (value: boolean | string) => value === false || value === "none";

export const canThink = (thinks: Thinks) => thinks?.some((value) => !isOff(value));
export const alwaysThinks = (thinks: Thinks) => (thinks?.length ? !thinks.some(isOff) : undefined);

// What the effort setting comes down to on this model
export function effortNote(thinks: Thinks): string | undefined {
  if (!thinks?.length) return undefined;
  if (!canThink(thinks)) return "This model can’t think, so effort does nothing.";
  if (thinks.every((value) => typeof value === "boolean")) {
    return alwaysThinks(thinks)
      ? "This model always thinks, so effort makes no difference."
      : "This model thinks or it doesn’t: low is off, and the other three are the same.";
  }
  return alwaysThinks(thinks) ? "This model always thinks. Low keeps it short." : undefined;
}

export const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 10e9 ? 1 : 0)} GB`;
// 262144 is sold as 256K, and 1048576 as 1M
export const tokens = (n: number) => (n >= 1_000_000 ? `${Math.floor(n / 1_000_000)}M` : n >= 1024 ? `${Math.round(n / 1024)}K` : `${n}`);

// Short, for next to a name in a list
export const abilities = (m: LocalModel) =>
  [canThink(m.thinks) && "thinks", m.tools && "uses tools", m.vision && "sees pictures"].filter(Boolean).join(", ");

// The graphics memory also has to hold the conversation, and the screen. Less
// than about 15% to spare and that gets doubtful.
export function fit(sizeBytes?: number, graphicsBytes?: number): "yes" | "maybe" | "no" | undefined {
  if (!sizeBytes || !graphicsBytes) return undefined;
  return sizeBytes > graphicsBytes ? "no" : sizeBytes > graphicsBytes * 0.85 ? "maybe" : "yes";
}

export const TOO_BIG = "Too big for this computer’s graphics memory, so it would be slow";
export const TIGHT = "Barely fits this computer’s graphics memory, and may be slow";

// Everything known about it, one short phrase each
export function describe(m: LocalModel, graphicsBytes?: number): { facts: string[]; warning?: string } {
  const facts = [
    m.remote && "Runs in Ollama’s cloud, not here",
    canThink(m.thinks) ? "Thinks" : m.thinks && "Can’t think",
    m.tools && "Uses tools",
    m.vision && "Sees pictures",
    m.maxContext && `Can remember up to ${tokens(m.maxContext)} tokens`,
    !m.remote && m.sizeBytes && gigabytes(m.sizeBytes),
    m.loaded && (m.context ? `Loaded, with room for ${tokens(m.context)} tokens` : "Loaded"),
  ].filter((fact): fact is string => Boolean(fact));
  const room = m.remote ? undefined : fit(m.sizeBytes, graphicsBytes);
  const warning = m.spills
    ? "Part of it didn’t fit in graphics memory, so it’s slower"
    : m.loaded ? undefined : room === "no" ? TOO_BIG : room === "maybe" ? TIGHT : undefined;
  return { facts, warning };
}

// Model lists are remembered from when a provider was tested. For local servers
// that answer now, use what they have now.
export function withLive(known: ConnectedProvider[], servers: LocalServers | null): ConnectedProvider[] {
  if (!servers) return known;
  const live = LOCAL_SERVERS.filter((id) => servers[id].up).map((id) => ({
    provider: id as string,
    name: providerName(id),
    models: servers[id].models.filter((m) => m.chats).map((m): Model => ({ id: m.id, name: m.name, provider: id })),
  }));
  return [
    ...known.map((p) => {
      const now = live.find((l) => l.provider === p.provider);
      return now ? { ...p, models: now.models } : p;
    }),
    ...live.filter((l) => !known.some((p) => p.provider === l.provider)),
  ].filter((p) => p.models.length > 0);
}

export const findLocal = (servers: LocalServers | null, provider: string, model: string) =>
  isLocalServer(provider) ? servers?.[provider].models.find((m) => m.id === model) : undefined;

// "gemma4:12b (thinks, uses tools)"
export function optionName(servers: LocalServers | null, provider: string, model: Model) {
  const local = findLocal(servers, provider, model.id);
  const can = local && abilities(local);
  return can ? `${model.name || model.id} (${can})` : model.name || model.id;
}
