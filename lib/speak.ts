// Has a model answer, and makes sure thinking doesn't eat the whole answer.
//
// A model can spend everything it has on thinking and then say nothing. On a
// local model that also fills its small context. So a local model is cut off
// after `localThinking` tokens of it. Whoever got no words out, for either
// reason, is asked once more: with the thoughts they already had, and without
// room to start over.
import { DEFAULT_CONDUCTOR } from "@/lib/conductor";
import { estimateTokens } from "@/lib/pricing";
import type { AIProvider, ChatConfig, ChatEvent } from "@/lib/providers";
import { isAgent, isLocal } from "@/lib/providers/directory";

const MOST_THOUGHTS = 12_000; // characters worth repeating back

export async function* speak(
  provider: AIProvider,
  config: ChatConfig,
  apiKey?: string,
  localThinking = DEFAULT_CONDUCTOR.localThinking // 0 = no limit
): AsyncGenerator<ChatEvent> {
  const thinkingLimit = (isLocal(provider.id) && localThinking) || undefined;
  let thoughts = "";
  let said = false;

  for await (const event of provider.chat({ ...config, thinkingLimit }, apiKey)) {
    if (event.type === "text" && event.text.trim()) said = true;
    if (event.type === "thinking") thoughts += event.text;
    yield event;
    // Leaving the loop hangs up, and the server stops generating
    if (thinkingLimit && !said && estimateTokens(thoughts) >= thinkingLimit) break;
  }
  config.signal?.throwIfAborted();
  if (said) return;

  const again: ChatConfig = { ...config, maxTokens: Math.max(4096, (config.maxTokens ?? 1024) * 2) };
  if (thoughts.trim() && !isAgent(provider.id)) {
    const note = `[You have already thought this over:\n${thoughts.trim().slice(-MOST_THOUGHTS)}\n\nThat's enough thinking. Give your finished reply now, without mentioning these notes.]`;
    again.instruction = [config.instruction, note].filter(Boolean).join("\n\n");
    again.effort = "low";
    yield { type: "thinking", text: "\n\n" };
  }
  yield* provider.chat(again, apiKey);
}
