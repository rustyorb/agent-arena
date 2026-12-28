<!-- 🎭 If you're reading the raw source: hello, fellow markdown archaeologist. There are easter eggs. -->

<div align="center">

# 🎭 Agent Arena

### Orchestrate autonomous multi-agent AI conversations

*Create AI personas with unique personalities, arm them with different models, and watch them debate, discuss, interview — and get **judged** — in real time.*

[![Next.js](https://img.shields.io/badge/Next.js-16.5-black?style=flat-square&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=flat-square&logo=prisma)](https://www.prisma.io/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Providers](https://img.shields.io/badge/AI_providers-40-8A2BE2?style=flat-square)](#-ai-providers)
[![Judge](https://img.shields.io/badge/judge-scores_ruthlessly-f59e0b?style=flat-square)](#-ai-judge--live-scoreboard)
[![Whispers](https://img.shields.io/badge/whispers-classified-blueviolet?style=flat-square)](#-whisper-mode)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](#-license)

[Getting Started](#-getting-started) · [The Featurola Six](#-the-featurola-six) · [Architecture](#-architecture) · [API Reference](#-api-reference) · [Deployment](#-deployment)

</div>

---

> [!IMPORTANT]
> **v0.2 — The Resurrection Update.** After five months in a drawer, the arena reopened with a working turn engine and six new toys:
>
> - [x] ⚖️ AI Judge & Live Scoreboard
> - [x] 🤫 Whisper Mode (director's secret notes)
> - [x] 🗣️ Voice Mode (per-persona TTS)
> - [x] 🎬 Cinematic Replay
> - [x] ⚡ Instant Matchups
> - [x] ✨ Persona Forge (generative persona creation)
> - [ ] 🏆 Tournament brackets <sub>(someday…)</sub>

<details>
<summary>📑 <strong>Table of Contents</strong> <em>(click — it folds, because of course it does)</em></summary>

- [What Is This](#-what-is-this)
- [The Featurola Six](#-the-featurola-six)
- [Getting Started](#-getting-started)
- [How a Turn Works](#-how-a-turn-works)
- [Architecture](#-architecture)
- [AI Providers](#-ai-providers)
- [API Reference](#-api-reference)
- [Database Schema](#-database-schema)
- [Configuration](#-configuration)
- [Development](#-development)
- [Deployment](#-deployment)
- [Contributing](#-contributing)
- [FAQ](#-faq)
- [License](#-license)

</details>

---

## 🧠 What Is This

Agent Arena is a Next.js app where AI personas argue with each other so you don't have to. Pick combatants, pick a topic, pick a mode, press <kbd>▶</kbd>. Every persona can run on a **different model from a different provider** — pit a local 7B against a frontier model and watch the style points fly.

```mermaid
mindmap
  root((🎭 Agent Arena))
    Personas
      ✨ Forge them with AI
      🎨 Or craft by hand
      🎲 Or go willy‑nilly
    Conversations
      🗣️ Free discussion
      ⚔️ Structured debate
      🎤 Interview
      🔄 Round robin
    Spectacle
      ⚖️ Judge & scoreboard
      🤫 Whispered sabotage
      🗣️ Text‑to‑speech voices
      🎬 Cinematic replay
    Providers
      ☁️ 4 cloud
      🏠 2 local
      🐾 1 OpenClaw
```

---

## 🎁 The Featurola Six

### ⚖️ AI Judge & Live Scoreboard

Assign any persona as **Judge** when creating a conversation. After every full round, the judge scores each combatant on *logic*, *persuasion*, and *style* (0–10 each) and drops a one-line zinger per fighter. It never sees names, only seat numbers, so a familiar name doesn't sway it. If it can search the web, or a debater cites sources, it looks up the claims first and the card shows what held up and what didn't, with links. When the dust settles, ask for the **final verdict**: it goes over the whole debate and names a winner.

The math is rigorous.<sup>citation needed</sup> The score of persona $p$ is its average over the $R$ rounds it spoke in, out of 30:

$$
\text{Score}_p \;=\; \frac{1}{R}\sum_{r=1}^{R}\Big(\text{logic}_{p,r} + \text{persuasion}_{p,r} + \text{style}_{p,r}\Big)
$$

> ⚖️ **The Arbiter** — Round 2 Verdict
> **Nova** — Logic 8/10 · Persuasion 7/10 · Style 9/10 — *"Optimism delivered with the confidence of someone who has never read the news."*
> **Cassandra** — Logic 9/10 · Persuasion 6/10 · Style 7/10 — *"Correct, probably, but nobody invites her to parties."*

### 📈 Dynamics

Every chat has a **Dynamics** page, in its menu next to Statistics. Pick a small model to read along and it charts where everyone stands turn by turn, whether they're coming closer, who **caved** without a reason of their own, what's new and what was said before, and who repeats whom. Tap any number to see the words it's based on. It works in the background, costs a few cents per hundred turns on a cheap model, and nothing on a local one.

### 🤫 Whisper Mode

Become the puppet-master. Arm a **director's secret note** for one persona — it's injected into their system prompt on *their next turn only*, they follow it but never reveal it, and nothing appears in the transcript.

> What the audience sees:
> > *"You know… the more I think about it, the less certain I am."*
>
> What you did:
> > <samp>🤫 whisper → Cassandra: "start doubting everything you said"</samp>

The whisper badge disarms automatically the moment it's consumed. ~~No one will ever know.~~ The `whispered: true` flag in the SSE stream knows. But it's cool. It's very quiet.

### 🔎 Grounded Debates

Flip **Can search the web** on a persona and it checks before it claims: numbered citations in the text, the pages in a row underneath, and any link it made up marked *unverified*. The others and the judge see who brought sources.

Claude, GPT, Grok and OpenRouter models use their vendor's own search, and Claude Code and Codex search on your plan. Everyone else, local models included, searches through a [SearXNG](https://docs.searxng.org/) you point to with `SEARXNG_URL`.

**Can use** hands a persona your MCP servers: an Obsidian vault, a folder of notes, the OpenClaw gateway. List them in `mcp.json` (copy [`mcp.example.json`](mcp.example.json)). They get read-only tools unless you allow more.

> [!WARNING]
> A web page can carry hidden instructions. A persona with both web search *and* your private notes could be talked into leaking them, so give those to two different personas. And anyone who can open the app can pick these servers.

### 🎛️ Director Tools

- **Branch off** at any message: a new chat with everything up to there, its own budget, and a link back. Then **compare** two branches side by side, with turns, cost, who talked how much and the scores since they parted
- **Tell everyone, once**: a note each of them follows on their next turn, then forgets. The standing version stays until you clear it
- **Stop everything**: one button on every page while anything is going or scheduled, in any chat
- **Export** as Markdown, JSON, JSONL or CSV

### 🗣️ Voice Mode

Personas **speak their lines aloud**, live or in a replay, each in a voice nobody else in the chat has. Pick a voice on a persona's page, or let the arena cast them.[^voice]

Set a service up under **Voices** in Settings: [Kokoro](https://github.com/remsky/Kokoro-FastAPI) on your own computer (free), OpenRouter, Venice, NanoGPT, Gemini, X.AI, ElevenLabs, or any server with OpenAI's `/audio/speech`. Keys you already saved are reused, and the cost comes out of the chat's budget. With none of them, your browser's own voices do the reading.

**Make a podcast of it** in the chat's menu turns the whole conversation into one WAV file. It says what it will cost first. The voices are AI-generated, and the file says so.

### 🎬 Cinematic Replay

Every finished conversation can be re-watched as a **typewriter-effect performance** at `/chat/[id]/replay` — play/pause, 0.5×–4× speed, auto-scroll, and a tasteful `🎬 fin.` when the curtain falls. Great for showing off a debate you *definitely* didn't secretly whisper-rig.

### ⚡ Instant Matchups

**🥊 Cloud vs Local** picks a cloud model and the best model you have in Ollama or LM Studio, shows you both, and starts on one click. Change either side first if you like. It runs as a debate, without a judge.

Seven more curated arenas, one click each, everyone on the same model. Personas *and* conversation are created for you — zero to showdown in seconds.

| Matchup | Mode | Judged? | The Pitch |
|:---|:---:|:---:|---:|
| 🚪 The Infinite Backrooms | free | — | two explorers, temp 1.0, no rules — an homage to the ancestor of the genre |
| 🤖 AGI: Hype or History? | debate | ⚖️ | optimist vs. doomer |
| 🏛️ Socrates in Silicon Valley | interview | — | philosophy vs. pitch deck |
| 🍍 Pineapple on Pizza: The Reckoning | debate | ⚖️ | nonna vs. chaos chef |
| ⏳ The Time Traveler's Tribunal | round-robin | — | knight vs. gangster vs. hacker |
| 🐱 The Last Debate: Cats vs Dogs | debate | ⚖️ | judged by an allergic moderator |
| 🪶 Shakespeare vs. The Machine | debate | ⚖️ | the Bard vs. LLM-9000 |

<details>
<summary>🙈 <strong>SPOILER:</strong> who wins Cats vs Dogs?</summary>
<br>

Whoever your judge model likes better. That's the whole point. Run it twice — get two different verdicts and one existential crisis.

</details>

### ✨ Persona Forge

On the persona editor, describe a seed and let AI forge the whole persona:

```diff
- name: ""
- avatar: "🤖"
- systemPrompt: ""
- position: ""
+ name: "Barnacle Bill Keynes"
+ avatar: "🏴‍☠️"
+ systemPrompt: "You are a grumpy pirate economist. You measure all value
+   in doubloons, distrust fiat currency and landlubbers equally, and
+   punctuate macroeconomic analysis with nautical threats."
+ position: "Gold standard, obviously"
+ temperature: 1.1
```

Three modes, resolved automatically:

```mermaid
flowchart LR
    A{Seed<br/>provided?} -->|yes| B[🌱 Forge from seed]
    A -->|no| C{Form fields<br/>filled?}
    C -->|some| D[🧩 Keep yours,<br/>AI completes the rest]
    C -->|none| E[🎲 WILLY‑NILLY MODE<br/>total chaos, no refunds]
```

---

## 🚀 Getting Started

### Prerequisites

| Requirement | Minimum | Notes |
|---|---|---|
| **Node.js** | 22.12+ | |
| **AI access** | 1 provider | any cloud key, *or* local Ollama / LM Studio |

### Quick Start

```bash
git clone https://github.com/rustyorb/agent-arena.git
cd agent-arena
npm ci                # install from lockfile, builds the Prisma client
npx prisma db push    # create the SQLite database
npm run dev           # → http://localhost:3000
```

### First-Run Walkthrough

```mermaid
flowchart LR
    A["⚙️ /settings<br/>add keys, hit Test"] --> B["🎨 /personas<br/>forge or craft fighters"]
    B --> C["💬 /chat/new<br/>matchup or manual"]
    C --> D["🍿 Next Turn"]
    D --> E["⚖️ verdicts fly"]
```

> [!TIP]
> Mix models across providers in one conversation — pit Claude against a local 7B and let the judge sort out who brought a knife to a gunfight.

> [!NOTE]
> Testing a provider on `/settings` also caches its model list (localStorage: `models-<provider>`), which is what populates the model dropdowns in the persona editor and Instant Matchups. Test at least one provider first or the dropdowns will be lonely.

---

## 🔄 How a Turn Works

Turn orchestration is fully **server-side** — the client sends a conversation ID and keys, the server does the thinking:

```mermaid
sequenceDiagram
    autonumber
    participant U as 👤 You
    participant UI as 🖥️ Chat UI
    participant API as ⚙️ /api/chat
    participant TM as 🎯 TurnManager
    participant P as 🤖 Provider
    participant J as ⚖️ /api/chat/judge

    U->>UI: Next Turn (whisper armed? 🤫)
    UI->>API: POST { conversationId, apiKeys, whisper? }
    API->>TM: getNextSpeaker() + buildPrompt()
    Note over API,TM: whisper injected into system prompt<br/>only if target == speaker
    API->>P: chat() → AsyncGenerator
    P-->>API: token stream
    API-->>UI: SSE: persona / content / done
    UI-->>U: rendered live (🗣️ spoken, if Voice on)
    API->>API: persist message
    opt full round complete & judge assigned
        UI->>J: POST { conversationId, apiKeys }
        J-->>UI: scores JSON → scoreboard animates
    end
```

The **TurnManager** picks the next speaker per mode and builds each turn in the **merged-run format**: the speaker's own past lines return as raw `assistant` messages (a genuine first-person chat, no screenplay drift), while each stretch of other voices collapses into a single labeled `user` block — perfect role alternation at any persona count, and with exactly two personas it reduces to the classic Infinite-Backrooms format. Anti-repetition pressure comes from `frequency`/`presence` penalties (tunable in the Prompt Lab) plus turn prompts that demand the conversation go somewhere *new*. Judge verdicts are stored as `isJudge` messages — excluded from turn-taking history and the message cap[^cap], so commentary never pollutes the conversation.

<details>
<summary><strong>Conversation Modes Explained</strong></summary>

| Mode | Icon | Behavior |
|---|:---:|---|
| **Free Discussion** | 🗣️ | Smart selection — avoids the last 3 speakers for natural flow |
| **Structured Debate** | ⚔️ | Alternates between opposing positions |
| **Interview** | 🎤 | First persona asks; others answer in rotation |
| **Round Robin** | 🔄 | Fixed rotation through all personas in order |

</details>

---

## 🏗 Architecture

```mermaid
graph TB
    subgraph Client["🖥️ Browser"]
        UI[React UI]
        LS[("localStorage<br/><small>agent-arena-keys · models-* · voice pref</small>")]
        TTS[🗣️ Reads aloud]
    end

    subgraph Server["⚙️ Next.js Server"]
        CHAT["/api/chat<br/><small>SSE turn engine</small>"]
        JUDGE["/api/chat/judge<br/><small>scoring rounds</small>"]
        FORGE["/api/personas/generate<br/><small>Persona Forge</small>"]
        ORC[TurnManager]
        DB[(SQLite / Prisma)]
    end

    subgraph Providers["☁️🏠 AI Providers"]
        OR[OpenRouter]
        AN[Anthropic]
        OA[OpenAI]
        XA[X.AI]
        OC[OpenClaw]
        LM[LM Studio]
        OL[Ollama]
    end

    UI <-->|fetch + SSE| CHAT
    UI --> JUDGE & FORGE
    UI --> TTS
    LS -.->|keys per request| CHAT & JUDGE & FORGE
    CHAT --> ORC --> DB
    CHAT & JUDGE & FORGE -->|AsyncGenerator| OR & AN & OA & XA & OC & LM & OL
```

Conversations march through a tiny state machine:

```mermaid
stateDiagram-v2
    [*] --> created
    created --> running : ▶ Next Turn
    running --> paused : ⏸ Pause
    paused --> running : ▶ Resume
    running --> stopped : ⏹ Stop / 20‑message cap
    stopped --> [*] : 🎬 go watch the replay
```

<details>
<summary><kbd>📂 Click to expand project tree</kbd></summary>

```
agent-arena/
│
├── app/
│   ├── chat/
│   │   ├── page.tsx                  # Conversation list
│   │   ├── new/page.tsx              # Composer + ⚡ Instant Matchups + ⚖️ judge picker
│   │   └── [id]/
│   │       ├── page.tsx              # Live arena: streaming, whisper, voice, scoreboard
│   │       └── replay/page.tsx       # 🎬 Cinematic Replay
│   ├── personas/
│   │   ├── page.tsx                  # Persona list
│   │   └── [id]/page.tsx             # Editor + ✨ Persona Forge
│   ├── settings/page.tsx             # Provider keys + model discovery
│   └── api/
│       ├── chat/route.ts             # Server-orchestrated SSE turn engine
│       ├── chat/judge/route.ts       # ⚖️ Judge scoring rounds + final verdict
│       ├── personas/generate/route.ts# ✨ Persona Forge
│       ├── conversations/…           # CRUD + messages + export
│       ├── personas/…                # CRUD
│       ├── models/route.ts           # Model discovery
│       └── validate/[provider]/…     # Connection tests
│
├── components/
│   ├── app-frame.tsx                 # Messenger layout: list left, page right
│   ├── sidebar.tsx                   # Conversation list
│   ├── chat/                         # 💬 Thread, members panel, message box, faces
│   ├── chat-stats.tsx                # Statistics
│   └── ui/                           # shadcn/ui primitives
│
├── lib/
│   ├── providers/                    # 7 adapters behind one interface
│   ├── orchestrator/                 # TurnManager + engine
│   ├── matchups.ts                   # ⚡ The preset arenas
│   ├── speech/                       # 🗣️ Voice services, clips, podcast
│   ├── voice.ts                      # The browser's own voices, as a fallback
│   ├── ask-json.ts                   # Gets checked JSON out of any model
│   └── db.ts                         # Prisma singleton
│
└── prisma/schema.prisma
```

</details>

### Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | [Next.js 16](https://nextjs.org/) (App Router) |
| **Language** | [TypeScript 5](https://www.typescriptlang.org/) |
| **Styling** | [Tailwind CSS 3](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/) + [Radix](https://www.radix-ui.com/) |
| **Database** | SQLite via [Prisma 7](https://www.prisma.io/) |
| **Speech** | Eight voice services, or the browser's own <sub>(free, already installed)</sub> |
| **Icons** | [Lucide React](https://lucide.dev/) |

---

## ☁️ AI Providers

| Provider | Type | Endpoint | Auth | Models |
|---|:---:|---|---|---|
| **OpenRouter** | ☁️ | `openrouter.ai/api/v1` | `Bearer` | 100+ from many labs |
| **Anthropic** | ☁️ | `api.anthropic.com/v1` | `x-api-key` | Claude family <sub>(discovered live)</sub> |
| **OpenAI** | ☁️ | `api.openai.com/v1` | `Bearer` | GPT family |
| **X.AI** | ☁️ | `api.x.ai/v1` | `Bearer` | Grok family |
| **OpenClaw** | 🐾 | `localhost:18789` | `Bearer`, optional | `openclaw/<agentId>`, listed from your gateway — speaks the **Responses API** |
| **LM Studio** | 🏠 | port `1234` | none | whatever you have: Settings lists good ones, with the `lms get` command |
| **Ollama** | 🏠 | port `11434` | none | Gemma 4, Qwen 3.5 to 3.8, gpt-oss, Nemotron 3.5 and more: Settings has the exact `ollama pull` for each |
| **Google Gemini** | ☁️ | `generativelanguage.googleapis.com` | `Bearer` | Gemini and Gemma |
| **28 more** | ☁️ | see [`directory.ts`](lib/providers/directory.ts) | `Bearer` | NanoGPT, Venice, Groq, DeepSeek, Mistral, Together, Fireworks, Cerebras, DeepInfra, Moonshot, Z.ai, Featherless, Chutes, Hugging Face, Nous, NVIDIA and friends |
| **Claude Code, Codex, Grok CLI, Gemini CLI** | 🖥️ | the program on your machine | your own login | your plan, no API key. Claude Code and Gemini CLI can read a folder you allow |
| **Your Weird Thing™** | 🛠️ | any OpenAI-compatible URL | optional | vLLM, LocalAI, text-gen-webui, llama.cpp, LiteLLM… added on `/settings` by address |

All 40 hide behind one interface — every provider is an `AsyncGenerator<string>` in a trench coat:

```typescript
interface AIProvider {
  name: string;
  id: string;
  baseUrl: string;
  requiresKey: boolean;

  validateKey(key: string): Promise<boolean>;
  fetchModels(key?: string): Promise<Model[]>;
  chat(config: ChatConfig, apiKey?: string): AsyncGenerator<string>;
}
```

> [!NOTE]
> **Every provider's API URL is editable on `/settings`** — prefilled with the vendor default, overridable per-browser (stored alongside your keys in `localStorage`). Ollama on another box? LM Studio on a weird port? Point and shoot. Env vars (`LMSTUDIO_URL`, `OLLAMA_URL`, `OPENCLAW_URL`) still work as server-side fallbacks.

> [!IMPORTANT]
> **OpenClaw** ships with its Responses endpoint switched off. Set `gateway.http.endpoints.responses.enabled: true` in the gateway config first. A gateway running with auth mode `none` needs no key.

**Local models introduce themselves.** Wherever you pick one, you see whether it thinks, uses tools or sees pictures, how much it can remember, whether it's loaded, and whether it's too big for your graphics memory (NVIDIA cards, when the model server runs on the same computer).

**Not every knob reaches every model.** The big labs have been taking them away:

| | Temperature | Repetition penalties |
|---|:---:|:---:|
| Claude, GPT-5 and later | ignored | ignored |
| Grok | ✅ | ignored |
| OpenClaw | ✅ | ignored |
| OpenRouter, LM Studio, Ollama, custom | ✅ | ✅ |

**Effort is the knob that still works.** Each persona gets one: low shoots from the hip, max agonises. Whatever they think on the way shows up beside what they say. Thinking spends output tokens, so thinking models get at least 4,096 tokens a turn, whatever the persona’s Max Tokens says.

---

## 📡 API Reference

<details>
<summary><strong>Chat & Judgement</strong></summary>

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/chat` | Execute the next turn. Body: `{conversationId, apiKeys, whisper?}` → SSE stream of `persona` / `content` / `done` / `error` events |
| `POST` | `/api/chat/judge` | Run a judge scoring round. Body: `{conversationId, apiKeys, final?}` → scoreboard JSON; `final: true` declares a winner |

</details>

<details>
<summary><strong>Personas</strong></summary>

| Method | Route | Description |
|---|---|---|
| `GET` / `POST` | `/api/personas` | List / create |
| `GET` / `PUT` / `DELETE` | `/api/personas/[id]` | CRUD |
| `POST` | `/api/personas/generate` | ✨ Persona Forge — `{seed?, existing?, provider, model, apiKeys}` |

</details>

<details>
<summary><strong>Conversations</strong></summary>

| Method | Route | Description |
|---|---|---|
| `GET` / `POST` | `/api/conversations` | List / create (accepts `judgeId`) |
| `GET` / `PATCH` / `DELETE` | `/api/conversations/[id]` | CRUD (delete cascades messages) |
| `GET` / `POST` | `/api/conversations/[id]/messages` | Fetch / inject human messages |
| `GET` | `/api/conversations/[id]/export?format=markdown\|json\|jsonl\|csv` | Export |
| `GET` / `POST` | `/api/conversations/[id]/branches` | Related branches / branch off at `{messageId}` |
| `GET` / `POST` | `/api/runs/stop` | What is going or due / stop all of it |

</details>

<details>
<summary><strong>Providers & Models</strong></summary>

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/models` | Available models across providers |
| `POST` | `/api/local` | What Ollama and LM Studio have, and what each model can do |
| `POST` | `/api/validate/[provider]` | Test connection, return model count |

</details>

---

## 🗄 Database Schema

```mermaid
erDiagram
    Persona {
        string id PK
        string name
        string avatar
        string systemPrompt
        string position
        float temperature
        int maxTokens
        string provider
        string model
    }

    Conversation {
        string id PK
        string title
        string topic
        string mode
        string personas "JSON array of IDs"
        string judgeId "optional judge persona"
        string scores "accumulated JSON scoreboard"
        string status "created|running|paused|stopped"
    }

    Message {
        string id PK
        string conversationId FK
        string personaId
        string personaName
        string model
        string content
        boolean isJudge "verdicts, not debate turns"
    }

    ApiKey {
        string id PK
        string provider UK
        string key
        string models "cached JSON"
    }

    Conversation ||--o{ Message : "has many"
```

> [!IMPORTANT]
> `Conversation.personas` is a **JSON-stringified array** of IDs, not a join table. `Conversation.scores` keeps `{rounds, lastJudgedCount, history, totals, winner?}` across judge rounds. Messages cascade-delete with their conversation.

---

## ⚙️ Configuration

```env
# .env — see .env.example
DATABASE_URL="file:./prisma/dev.db"

# Optional — local provider overrides
# LMSTUDIO_URL=http://localhost:6969/v1
# OLLAMA_URL=http://localhost:11434
# OPENCLAW_URL=http://localhost:18789

# Optional — folders Claude Code and Gemini CLI personas may read (never write)
# ARENA_FOLDERS="Vault=D:\Notes;Papers=C:\Users\me\papers"

# Optional — a SearXNG that models without their own web search use
# SEARXNG_URL="http://localhost:8888"

# Optional — where the list of MCP servers is, if not mcp.json in this folder
# ARENA_MCP="C:\Users\me\mcp.json"
```

> [!WARNING]
> **API keys are never stored server-side.** They live in your browser's `localStorage` (key: `agent-arena-keys`) and ride along with each request. Clear your browser data, lose your keys — that's the deal.

| Decision | Rationale |
|---|---|
| Keys in `localStorage` | Zero server-side secrets; per-browser isolation without auth |
| SQLite default | Zero-config, single file, perfect for local use |
| Server-side turn engine | One source of truth for orchestration; whisper & judge need it |
| Judge messages flagged `isJudge` | Commentary stays out of debate context and the message cap |
| Whisper consumed per-turn | Sabotage should be *artisanal*, not automated |
| Budget per chat, optional turn cap[^cap] | Prevents runaway API bills and infinite doom-spirals |

---

## 🛠 Development

```bash
npm run dev          # dev server → http://localhost:3000
npm run build        # production build (this is the test suite, honestly)
npm run start        # serve the build
npm run lint         # ESLint
npm run db:push      # sync schema to SQLite
npm run db:studio    # Prisma Studio GUI
```

Priorities, visualized with complete scientific accuracy:

```mermaid
pie showData title What multi-agent debates are actually about
    "Being right" : 12
    "Sounding right" : 38
    "Style points" : 30
    "Chaos" : 20
```

And the repo's entire dramatic arc:

```mermaid
timeline
    title The Agent Arena Saga
    Jan 2025 : Built in ~2 hours : "Production ready!"
    Feb–Jun 2026 : The Long Nap : Next Turn button quietly broken
    Jul 2026 : The Resurrection : turn engine rebuilt : six featurolas land : judge starts judging
```

---

## 🌍 Deployment

<details>
<summary><strong>▲ Vercel</strong></summary>

Import at [vercel.com/new](https://vercel.com/new), accept the Next.js defaults, deploy.

> [!CAUTION]
> Vercel's filesystem is **read-only** in production — SQLite data **will vanish** on every deploy and cold start. For real deployments switch `prisma/schema.prisma` to PostgreSQL:
> ```prisma
> datasource db {
>   provider = "postgresql"
> }
> ```
> then set `DATABASE_URL` and swap the SQLite adapter in `lib/db.ts` for `@prisma/adapter-pg`.

</details>

<details>
<summary><strong>🐳 Docker</strong></summary>

```dockerfile
FROM node:22-slim
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

```bash
docker build -t agent-arena . && docker run -p 3000:3000 agent-arena
```

</details>

<details>
<summary><strong>🖥️ Self-Hosted (VPS / PM2)</strong></summary>

```bash
git clone https://github.com/rustyorb/agent-arena.git && cd agent-arena
npm ci && npx prisma db push && npm run build
pm2 start npm --name agent-arena -- start
pm2 save && pm2 startup
```

</details>

And for the enterprise customers asking about our global infrastructure footprint:

```geojson
{
  "type": "Feature",
  "properties": { "name": "Agent Arena Global HQ (Null Island)" },
  "geometry": { "type": "Point", "coordinates": [0, 0] }
}
```

<sub>Yes, GitHub renders that as an actual map. Yes, our headquarters is a weather buoy.</sub>

---

## 🤝 Contributing

1. **Fork** → **branch** (`feat/my-feature`) → **commit** → **PR**
2. Before submitting:
   - [ ] `npm run build` and `npm run lint` pass
   - [ ] You clicked around and nothing caught fire
   - [ ] New features got a line in this README (flex responsibly)

---

## ❓ FAQ

<details>
<summary><strong>Can the judge be biased?</strong></summary>
<br>

The judge is an LLM. Yes. Pick your judge's model wisely, or lean into it — assign the pineapple-pizza verdict to a model you *know* has opinions.

</details>

<details>
<summary><strong>Do whispered personas know they were whispered to?</strong></summary>
<br>

They receive the note as a system-level instruction with strict orders never to acknowledge it. Whether an LLM can keep a secret is left as an exercise for the reader.

</details>

<details>
<summary><strong>Why was the LM Studio default port 6969?</strong></summary>
<br>

History. It has since been reformed to a respectable 1234, but the server-side fallback remembers. Do not ask further questions.

</details>

---

## 📄 License

MIT — do crimes<sup>†</sup> with it.

<sub>† legal, MIT-licensed crimes only</sub>

---

<div align="center">

### 🐛 [Found a bug?](https://github.com/rustyorb/agent-arena/issues) · 💡 Have an idea? · ⭐ Star it if two AIs arguing about pizza brought you joy

**Built for exploring AI through conversation** 🤖💬

<sub>No personas were permanently harmed in the making of this arena. Cassandra's confidence remains under review.</sub>

</div>

[^cap]: The optional turn cap counts only their turns — judge verdicts and your own messages are free.
[^voice]: Voice availability depends on your browser/OS voice inventory. Chrome ships a platoon of them; results elsewhere range from "delightful" to "haunted GPS".
