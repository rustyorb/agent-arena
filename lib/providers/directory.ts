// Every built-in provider, in the order they're listed. Safe to import in the
// browser. To add one that speaks OpenAI's Chat Completions, add a line here.

export interface ProviderInfo {
  id: string;
  name: string;
  url: string;
  key: "required" | "optional" | "none";
  // `own` ones have their own file in this folder, the rest share compat.ts
  own?: true;
  // Runs as a program on the server, on the user's own plan
  agent?: true;
  folders?: true; // an agent that can be kept inside the one folder it's given
  // How it looks things up. "own": its vendor searches the web for it. "never":
  // it can't be given a search or any other tool. The rest get theirs from us.
  search?: "own" | "never";
}

export const DIRECTORY: ProviderInfo[] = [
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1", key: "required", own: true, search: "own" },
  { id: "anthropic", name: "Anthropic", url: "https://api.anthropic.com/v1", key: "required", own: true, search: "own" },
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1", key: "required", own: true, search: "own" },
  { id: "xai", name: "X.AI (Grok)", url: "https://api.x.ai/v1", key: "required", own: true, search: "own" },
  { id: "gemini", name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "required" },
  { id: "lmstudio", name: "LM Studio", url: "http://localhost:1234/v1", key: "none", own: true },
  { id: "ollama", name: "Ollama", url: "http://localhost:11434", key: "none", own: true },
  { id: "openclaw", name: "OpenClaw", url: "http://localhost:18789", key: "optional", own: true },

  { id: "claude-code", name: "Claude Code", url: "", key: "none", own: true, agent: true, folders: true, search: "own" },
  { id: "codex-cli", name: "Codex CLI", url: "", key: "none", own: true, agent: true, search: "own" },
  { id: "grok-cli", name: "Grok CLI", url: "", key: "none", own: true, agent: true, search: "never" },
  { id: "gemini-cli", name: "Gemini CLI", url: "", key: "none", own: true, agent: true, folders: true, search: "never" },

  { id: "nanogpt", name: "NanoGPT", url: "https://nano-gpt.com/api/v1", key: "required" },
  { id: "venice", name: "Venice", url: "https://api.venice.ai/api/v1", key: "required" },
  { id: "aimlapi", name: "AI/ML API", url: "https://api.aimlapi.com/v1", key: "required" },
  { id: "arliai", name: "ArliAI", url: "https://api.arliai.com/v1", key: "required" },
  { id: "cerebras", name: "Cerebras", url: "https://api.cerebras.ai/v1", key: "required" },
  { id: "chutes", name: "Chutes", url: "https://llm.chutes.ai/v1", key: "required" },
  { id: "cohere", name: "Cohere", url: "https://api.cohere.ai/compatibility/v1", key: "required" },
  { id: "deepinfra", name: "DeepInfra", url: "https://api.deepinfra.com/v1/openai", key: "required" },
  { id: "deepseek", name: "DeepSeek", url: "https://api.deepseek.com/v1", key: "required" },
  { id: "featherless", name: "Featherless", url: "https://api.featherless.ai/v1", key: "required" },
  { id: "fireworks", name: "Fireworks", url: "https://api.fireworks.ai/inference/v1", key: "required" },
  { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1", key: "required" },
  { id: "huggingface", name: "Hugging Face", url: "https://router.huggingface.co/v1", key: "required" },
  { id: "hyperbolic", name: "Hyperbolic", url: "https://api.hyperbolic.xyz/v1", key: "required" },
  { id: "infermatic", name: "Infermatic", url: "https://api.totalgpt.ai/v1", key: "required" },
  { id: "minimax", name: "MiniMax", url: "https://api.minimax.io/v1", key: "required" },
  { id: "mistral", name: "Mistral", url: "https://api.mistral.ai/v1", key: "required" },
  { id: "moonshot", name: "Moonshot (Kimi)", url: "https://api.moonshot.ai/v1", key: "required" },
  { id: "nebius", name: "Nebius", url: "https://api.tokenfactory.nebius.com/v1", key: "required" },
  { id: "nous", name: "Nous Research", url: "https://inference-api.nousresearch.com/v1", key: "required" },
  { id: "novita", name: "Novita", url: "https://api.novita.ai/openai/v1", key: "required" },
  { id: "nvidia", name: "NVIDIA", url: "https://integrate.api.nvidia.com/v1", key: "required" },
  { id: "parasail", name: "Parasail", url: "https://api.parasail.io/v1", key: "required" },
  { id: "qwen", name: "Qwen (Alibaba)", url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", key: "required" },
  { id: "requesty", name: "Requesty", url: "https://router.requesty.ai/v1", key: "required" },
  { id: "sambanova", name: "SambaNova", url: "https://api.sambanova.ai/v1", key: "required" },
  { id: "together", name: "Together", url: "https://api.together.xyz/v1", key: "required" },
  { id: "zai", name: "Z.ai (GLM)", url: "https://api.z.ai/api/paas/v4", key: "required" },
];

export const providerName = (id: string) => DIRECTORY.find((p) => p.id === id)?.name ?? id.replace(/^custom-/, "");

// Servers with a small context: this computer's own, and the ones people add
export const isLocal = (id: string) => id === "ollama" || id === "lmstudio" || !DIRECTORY.some((p) => p.id === id);

export const readsFolders = (id: string) => DIRECTORY.some((p) => p.id === id && p.folders);

export const isAgent = (id: string) => DIRECTORY.some((p) => p.id === id && p.agent);

export const searchesItself = (id: string) => DIRECTORY.some((p) => p.id === id && p.search === "own");

export const looksThingsUp = (id: string) => !DIRECTORY.some((p) => p.id === id && p.search === "never");
