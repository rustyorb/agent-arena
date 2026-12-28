// The Responses API, spoken by OpenAI, X.AI and OpenClaw.
import { Fallback, postJson, readJsonStream, splitSystem, withInstruction } from "./http";
import { ChatConfig, ChatEvent } from "./types";

export async function* streamResponses(
  name: string,
  url: string,
  headers: Record<string, string>,
  config: ChatConfig,
  extra: Record<string, unknown>,
  fallbacks: Fallback[] = []
): AsyncGenerator<ChatEvent> {
  const { system, rest } = splitSystem(withInstruction(config));

  const res = await postJson(
    name,
    url,
    headers,
    {
      model: config.model,
      ...(system && { instructions: system }),
      input: rest.map((m) => ({ type: "message", role: m.role, content: m.content })),
      stream: true,
      ...extra,
    },
    { signal: config.signal, fallbacks }
  );

  let summaryParts = 0;
  for await (const json of readJsonStream(res)) {
    switch (json.type) {
      case "response.output_text.delta":
        if (json.delta) yield { type: "text", text: json.delta };
        break;
      case "response.reasoning_summary_part.added":
        if (summaryParts++) yield { type: "thinking", text: "\n\n" };
        break;
      case "response.reasoning_summary_text.delta":
      case "response.reasoning_text.delta":
        if (json.delta) yield { type: "thinking", text: json.delta };
        break;
      case "response.incomplete": // hit the output token limit: keep what was said
      case "response.completed":
        return;
      case "error":
      case "response.failed": {
        const error = json.response?.error ?? json.error ?? json;
        throw new Error(`${name} error: ${error?.message || "the request failed"}`);
      }
    }
  }
}
