import { agentProviders } from "../agents";
import { anthropic } from "./anthropic";
import { createCompatProvider } from "./compat";
import { DIRECTORY } from "./directory";
import { lmstudio } from "./lmstudio";
import { ollama } from "./ollama";
import { openai } from "./openai";
import { openclaw } from "./openclaw";
import { openrouter } from "./openrouter";
import { AIProvider } from "./types";
import { xai } from "./xai";

export const providers: Record<string, AIProvider> = {
  openrouter, anthropic, openai, xai, openclaw, lmstudio, ollama,
  ...agentProviders,
  ...Object.fromEntries(
    DIRECTORY.filter((p) => !p.own).map((p) => [p.id, createCompatProvider(p.id, p.name, p.url, p.key === "required")])
  ),
};

// How everything gets a provider. The optional URL is a per-request override
// from /settings. An unknown id WITH a URL is one the user added themselves.
export function resolveProvider(id: string, baseUrl?: string): AIProvider | undefined {
  const url = baseUrl?.trim().replace(/\/+$/, "");
  const info = DIRECTORY.find((p) => p.id === id);
  if (!info) return url ? createCompatProvider(id, id, url, false) : undefined;
  if (!url || info.agent) return providers[id];
  // The hand-written ones read `this.baseUrl`, so a shallow copy is enough
  return info.own ? { ...providers[id], baseUrl: url } : createCompatProvider(id, info.name, url, info.key === "required");
}

export * from "./types";
