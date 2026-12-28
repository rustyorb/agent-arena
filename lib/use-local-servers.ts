"use client";

import { useCallback, useEffect, useState } from "react";
import { stored } from "@/lib/connected-models";
import type { LocalServers } from "@/lib/local-models";

// What Ollama and LM Studio have right now. null until they've answered.
export function useLocalServers(): [LocalServers | null, () => Promise<LocalServers | null>] {
  const [servers, setServers] = useState<LocalServers | null>(null);

  const look = useCallback(async () => {
    try {
      const res = await fetch("/api/local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiUrls: stored("agent-arena-urls", {}) }),
      });
      if (res.ok) {
        const found: LocalServers = await res.json();
        setServers(found);
        return found;
      }
    } catch {
      // Without an answer everything works as it did, only with less to say
    }
    return null;
  }, []);

  useEffect(() => { look(); }, [look]);
  return [servers, look];
}
