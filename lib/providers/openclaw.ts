import { AIProvider, Model, ChatConfig } from "./types";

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

  async *chat(config: ChatConfig, apiKey?: string): AsyncGenerator<string> {
    // Convert messages to OpenResponses input format
    const systemMsg = config.messages.find((m) => m.role === "system");
    const otherMsgs = config.messages.filter((m) => m.role !== "system");

    const input = otherMsgs.map((m) => ({
      type: "message" as const,
      role: m.role,
      content: m.content,
    }));

    const res = await fetch(`${this.baseUrl}/v1/responses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(apiKey) },
      body: JSON.stringify({
        model: config.model,
        input,
        ...(systemMsg && { instructions: systemMsg.content }),
        temperature: config.temperature,
        max_output_tokens: config.maxTokens ?? 1024,
        stream: true,
      }),
    });

    if (!res.ok) throw new Error(`OpenClaw error: ${res.status}`);
    if (!res.body) throw new Error("No response body");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6);
            if (data === "[DONE]") return;
            try {
              const json = JSON.parse(data);
              if (json.type === "response.output_text.delta") {
                const text = json.delta;
                if (text) yield text;
              } else if (json.type === "response.incomplete") {
                return; // hit the output token limit: keep what was said
              } else if (json.type === "response.failed") {
                const error = json.response?.error ?? json.error;
                throw new Error(error?.message || "OpenClaw request failed");
              }
            } catch (e) {
              if (e instanceof SyntaxError) continue;
              throw e;
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
