// The models this browser knows about: Settings caches each provider's list
// when it's tested.
import { DIRECTORY, providerName } from "@/lib/providers/directory";
import type { Model } from "@/lib/providers/types";

export interface ConnectedProvider {
  provider: string;
  name: string;
  models: Model[];
}

export const stored = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
};

export function connectedModels(): ConnectedProvider[] {
  const custom = stored<Array<{ id: string; name: string }>>("agent-arena-custom-providers", []);
  return [...DIRECTORY.map((p) => ({ id: p.id, name: providerName(p.id) })), ...custom]
    .map(({ id, name }) => ({ provider: id, name, models: stored<Model[]>(`models-${id}`, []) }))
    .filter((p) => Array.isArray(p.models) && p.models.length > 0);
}
