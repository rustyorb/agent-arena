import { streamResponses } from "./responses";
import { AIProvider, Model, ChatConfig, ChatEvent } from "./types";

// The gateway's `model` field names an agent, not an LLM: `openclaw/<agentId>`.
// `openclaw/default` always routes to whichever agent is configured as default.
const DEFAULT_AGENT: Model = {
  id: "openclaw/default",
  name: "OpenClaw (default agent)",
  provider: "openclaw",
};

// Gateways running with auth mode `none` take no key
const authHeaders = (key?: string): Record<string, string> =>
  key ? { Authorization: `Bearer ${key}` } : {};

export const openclaw: AIProvider = {
  name: "OpenClaw",
  id: "openclaw",
  baseUrl: process.env.OPENCLAW_URL || "http://localhost:18789",
  requiresKey: false,

  async validateKey(key: string): Promise<boolean> {
    try {
      // Free check first. Gateways too old to list agents 404 here, so ask
      // those for a one-token turn instead.
      const list = await fetch(`${this.baseUrl}/v1/models`, { headers: authHeaders(key) });
      // With the endpoint switched off, the gateway can answer with its web UI
      // instead, so insist on an actual list.
      if (list.status !== 404) return list.ok && Array.isArray((await list.json()).data);

      const res = await fetch(`${this.baseUrl}/v1/responses`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(key) },
        body: JSON.stringify({
          model: DEFAULT_AGENT.id,
          input: "hi",
          max_output_tokens: 1,
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchModels(key?: string): Promise<Model[]> {
    try {
      const res = await fetch(`${this.baseUrl}/v1/models`, { headers: authHeaders(key) });
      if (!res.ok) return [DEFAULT_AGENT];
      const data = await res.json();
      const agents = (data.data || [])
        .filter((m: any) => m.id.startsWith("openclaw/") && m.id !== DEFAULT_AGENT.id)
        .map((m: any) => ({ id: m.id, name: m.id, provider: "openclaw" }));
      return [DEFAULT_AGENT, ...agents];
    } catch {
      return [DEFAULT_AGENT];
    }
  },

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<ChatEvent> {
    // Its gateway has no field for a format
    yield* streamResponses(this.name, `${this.baseUrl}/v1/responses`, authHeaders(apiKey), { ...config, format: undefined }, {
      temperature: config.temperature,
      max_output_tokens: config.maxTokens ?? 1024,
    });
  },
};
