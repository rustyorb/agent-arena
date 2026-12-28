// Picks a model so nobody has to choose one first. Always shown before it's
// used, and always changeable.
import { DIRECTORY, isAgent, isLocal } from "@/lib/providers/directory";
import { isIn, LINEUP } from "@/lib/local-lineup";
import { canThink, fit, LocalModel, LOCAL_SERVERS, LocalServerId, LocalServers } from "@/lib/local-models";
import type { ConnectedProvider } from "@/lib/connected-models";

export interface Pick {
  provider: string;
  model: string;
}

// Good at conversation without being the dearest, and the newest of its kind.
// The version is read as a decimal: grok-4.20 came before grok-4.7.
const FAVOURITES: Array<[string, RegExp]> = [
  ["anthropic", /^claude-sonnet-(\d+(?:-\d)?)$/],
  ["openai", /^gpt-(\d+(?:\.\d+)?)-sol$/],
  ["gemini", /^(?:models\/)?gemini-(\d+(?:\.\d+)?)-flash$/],
  ["xai", /^grok-(\d+(?:\.\d+)?)$/],
  ["openrouter", /^anthropic\/claude-sonnet-(\d+(?:\.\d+)?)$/],
];

export const isCloud = (provider: string) => !isLocal(provider);

export function pickCloud(connected: ConnectedProvider[]): Pick | undefined {
  for (const [provider, kind] of FAVOURITES) {
    const newest = (connected.find((p) => p.provider === provider)?.models ?? [])
      .flatMap(({ id }) => {
        const version = id.match(kind)?.[1];
        return version ? { id, version: parseFloat(version.replace("-", ".")) } : [];
      })
      .sort((a, b) => b.version - a.version)[0];
    if (newest) return { provider, model: newest.id };
  }
  // Then any other vendor, and last a program that runs on somebody's own plan
  const rest = connected.filter((p) => isCloud(p.provider));
  // Shops list hundreds, in no useful order: look for the kinds people know
  for (const kind of KINDS) {
    for (const shop of rest) {
      const pick = newestOf(shop, kind);
      if (pick) return pick;
    }
  }
  const first = rest.find((p) => !isAgent(p.provider)) ?? rest[0];
  return first && { provider: first.provider, model: first.models[0].id };
}

// The best one that's installed: from the lineup if there is one, otherwise the
// biggest of the newer kind, which think and use tools. One that doesn't fit is
// only picked when there's nothing else.
export function pickLocal(servers: LocalServers): Pick | undefined {
  const installed = LOCAL_SERVERS.flatMap((provider) =>
    servers[provider].models
      .filter((m) => m.chats && !m.remote)
      .map((m) => ({ provider, m, big: fit(m.sizeBytes, servers[provider].graphicsBytes) === "no" }))
  );
  const rank = (provider: LocalServerId, m: LocalModel) => {
    const at = LINEUP.findIndex((entry) => isIn(provider, entry, m));
    return at < 0 ? LINEUP.length : at;
  };
  const modern = (m: LocalModel) => Number(Boolean(m.tools)) + Number(Boolean(canThink(m.thinks)));
  const best = installed.sort((a, b) =>
    Number(a.big) - Number(b.big) ||
    rank(a.provider, a.m) - rank(b.provider, b.m) ||
    modern(b.m) - modern(a.m) ||
    (b.m.sizeBytes ?? 0) - (a.m.sizeBytes ?? 0)
  )[0];
  return best && { provider: best.provider, model: best.m.id };
}

// One per kind of model, whoever sells it
const KINDS = [
  /(?:^|\/)claude-sonnet-(\d+(?:[.-]\d)?)$/,
  /(?:^|\/)gpt-(\d+(?:\.\d+)?)(?:-sol)?$/,
  /(?:^|\/)gemini-(\d+(?:\.\d+)?)-flash$/,
  /(?:^|\/)grok-(\d+(?:\.\d+)?)$/,
  /(?:^|\/)deepseek-(?:chat-)?v(\d+(?:\.\d+)?)(?:-flash)?$/,
  /(?:^|\/)qwen-?(\d+(?:[.-]\d+)?)-(?:plus|flash)$/,
  /(?:^|\/)glm-(\d+(?:[.-]\d+)?)$/,
  /(?:^|\/)kimi-k(\d+(?:[.-]\d+)?)$/,
  /(?:^|\/)mistral-(?:medium|large)-(\d+(?:[.-]\d+)?)$/,
];

const newestOf = ({ provider, models }: ConnectedProvider, kind: RegExp): Pick | undefined => {
  const [newest] = models
    .flatMap(({ id }) => {
      const version = id.match(kind)?.[1];
      return version ? [{ id, version: parseFloat(version.replace("-", ".")) }] : [];
    })
    .sort((a, b) => b.version - a.version);
  return newest && { provider, model: newest.id };
};

// Models that differ as much as possible, for a cast where everybody has their
// own. The makers come before the shops that resell them. One local model is
// enough: a second one would have to be loaded again every turn.
export function mix(cloud: ConnectedProvider[], servers: LocalServers | null, custom: Pick[]): Pick[] {
  const vendors = cloud.filter((p) => !isAgent(p.provider));
  const makers = ["anthropic", "openai", "gemini", "xai", "deepseek", "mistral", "zai", "moonshot"];
  const inOrder = [...vendors.filter((p) => makers.includes(p.provider)), ...vendors.filter((p) => !makers.includes(p.provider))];
  const picks = KINDS.flatMap((kind) => {
    for (const vendor of inOrder) {
      const pick = newestOf(vendor, kind);
      if (pick) return [pick];
    }
    return [];
  });
  const local = servers ? pickLocal(servers) : undefined;
  if (local) picks.splice(2, 0, local);
  // Whoever has nothing in there yet: other vendors, and programs on a plan
  for (const p of [...inOrder, ...cloud.filter((p) => isAgent(p.provider))]) {
    if (!picks.some((pick) => pick.provider === p.provider)) picks.push({ provider: p.provider, model: p.models[0].id });
  }
  return [...picks, ...custom];
}

// One from each server people added themselves. Last in line: nothing says
// what's on them.
export const pickCustom = (connected: ConnectedProvider[]): Pick[] =>
  connected.filter((p) => !DIRECTORY.some((d) => d.id === p.provider)).map((p) => ({ provider: p.provider, model: p.models[0].id }));

// Vendors that can be used right now: they've been tested, and still have a key
export const cloudOnly = (connected: ConnectedProvider[], keys: Record<string, string>) =>
  connected.filter((p) => isCloud(p.provider) && (keys[p.provider] || DIRECTORY.find((d) => d.id === p.provider)?.key !== "required"));
