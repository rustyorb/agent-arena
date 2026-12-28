# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
npm run dev          # Start Next.js dev server (http://localhost:3000)
npm run build        # Production build
npm run start        # Start production server
npm run lint         # ESLint (flat config, eslint.config.mjs)
npm run db:push      # Push Prisma schema changes to SQLite
npm run db:studio    # Open Prisma Studio GUI
```

Node 22.12+. First-time setup requires `npm ci` followed by `npx prisma db push`. `npm ci` runs `prisma generate` through `postinstall`; `db push` does **not** regenerate the client, so after editing the schema run `npx prisma generate` too.

## Architecture

Next.js 16 App Router (React 19, Turbopack) application that orchestrates multi-agent AI conversations. Users create AI personas, assign them models from various providers, and watch them debate/discuss topics autonomously.

### Provider Layer (`lib/providers/`)

Each file exports an object implementing the `AIProvider` interface (`types.ts`). The unified interface abstracts 7 providers (OpenRouter, Anthropic, OpenAI, X.AI, OpenClaw, LM Studio, Ollama) behind common `validateKey()`, `fetchModels()`, and `chat()` methods. `chat(config, apiKey?)` takes the API key as a separate second argument (not part of `config`) and returns an `AsyncGenerator<string>` that yields streaming text chunks. Each provider declares a `requiresKey: boolean`.

- Cloud providers (openrouter, anthropic, openai, xai) require API keys, use Bearer token auth (Anthropic uses `x-api-key` header instead)
- OpenClaw (`openclaw`) takes an optional key (gateways can run with auth mode `none`) and speaks the OpenAI **Responses API** (`POST /v1/responses` with `input`/`instructions` fields, `response.output_text.delta` SSE events) rather than the Chat Completions format the others use. Defaults to `http://localhost:18789`, configurable via `OPENCLAW_URL`. `model` names an agent, `openclaw/<agentId>`, listed from the gateway's `GET /v1/models`; `openclaw/default` is the fallback. The gateway serves none of this until `gateway.http.endpoints.responses.enabled: true`.
- Local providers (lmstudio, ollama) need no auth. Their base URLs point to the Windows host IP (`192.168.0.177`) since this runs in WSL2 — LM Studio on non-standard port `6969`. Configurable via `LMSTUDIO_URL` / `OLLAMA_URL` env vars. LM Studio is OpenAI-compatible (`/chat/completions`, `/models`); Ollama uses its native `/api/chat` + `/api/tags` endpoints.
- All providers discover models via API. Anthropic and OpenClaw fall back to a short built-in list when they can't.
- **Parameters differ per model.** `postDroppingRejected()` (`http.ts`) sends a request and, on a 400 naming one of the listed optional parameters, drops it and retries. Anthropic uses it for `output_config.effort` (Haiku 4.5 rejects it), OpenAI for temperature and penalties. Claude never gets a temperature; X.AI never gets penalties; OpenAI reasoning models get neither
- Thinking counts against the output cap on Claude and GPT reasoning models, so those go through `thinkingTokenBudget()`: at least 4096, and always double what was asked so the empty-turn retry still raises it
- Ollama's `/api/chat` has no top-level `system` field. The persona prompt must stay in `messages`
- `index.ts` re-exports all providers as `Record<ProviderId, AIProvider>` and a `getProvider()` helper.

### Orchestrator (`lib/orchestrator/`)

- **`TurnManager`**: Determines who speaks next based on conversation mode (free/debate/interview/round-robin). Builds prompts by combining persona system prompts with the last 10 messages of history. Hard limit of 20 messages per conversation.
- **`ConversationEngine`**: Wraps TurnManager with provider integration. Executes turns as an async generator that streams chunks, then persists completed messages to the database.

### State Management

Hybrid approach — API keys stored in browser `localStorage` (key: `agent-arena-keys`), personas and conversations persisted in SQLite via Prisma.

### API Routes (`app/api/`)

| Route | Methods | Purpose |
|---|---|---|
| `/api/chat` | POST | Executes the next turn, server-orchestrated. Body: `{conversationId, apiKeys, whisper?}`. Server loads the conversation, picks the speaker via `TurnManager`, builds the prompt (injecting any whisper note into the system prompt), and streams SSE lines `data: {type: 'persona'\|'content'\|'done'\|'error', data}` |
| `/api/chat/judge` | POST | AI Judge round. Body: `{conversationId, apiKeys, final?}`. Non-streaming: judge persona scores unjudged messages (logic/persuasion/style JSON), accumulates `Conversation.scores`, stores an `isJudge` verdict message; `final: true` also declares a winner |
| `/api/personas/generate` | POST | Persona Forge. Body: `{seed?, existing?, provider, model, apiKeys}` — AI-generates persona fields from a seed, completes partially-filled forms (filled fields are kept verbatim), or invents a random persona when both are empty |
| `/api/conversations` | GET, POST | List/create conversations |
| `/api/conversations/[id]` | GET, PUT, DELETE | Single conversation CRUD |
| `/api/conversations/[id]/messages` | GET, POST | Fetch messages / inject human messages |
| `/api/conversations/[id]/export` | GET | Export conversation as Markdown or JSON (?format=markdown\|json) |
| `/api/personas` | GET, POST | List/create personas |
| `/api/personas/[id]` | GET, PUT, DELETE | Single persona CRUD |
| `/api/models` | GET | Fetch available models from all providers |
| `/api/validate/[provider]` | POST | Test provider connection. Body: `{key?, apiUrl?}` → `{valid, modelCount, models}` — the settings page caches `models` to localStorage `models-<provider>` |

### Pages (`app/`)

| Route | Description |
|---|---|
| `/`, `/chat` | Getting-started steps next to the conversation list (on a phone, just the list) |
| `/settings` | Provider API key configuration with test/validate UI |
| `/personas` | Persona list and management |
| `/chat/new` | Create conversation (select personas, topic, mode, optional AI judge) + Instant Matchups (one-click preset arenas from `lib/matchups.ts`) |
| `/chat/[id]` | The group chat: streaming turns, auto-continue, joining in, members panel with whispers and scores, judge verdicts, read-aloud, statistics, export |
| `/chat/[id]/replay` | The same thread typed out again, with speed control |

### Database (SQLite via Prisma)

Prisma 7: the client is generated into `lib/generated/prisma` (gitignored) and imported from there, never from `@prisma/client`. The URL lives in `lib/database-url.ts`, shared by the app and `prisma.config.ts`; the default is `file:./prisma/dev.db`, relative to the project root. `lib/db.ts` sets the SQLite adapter's `timestampFormat` to `unixepoch-ms` to match rows written by Prisma 5. Don't remove it: mixed formats break every `orderBy: createdAt`.

Schema at `prisma/schema.prisma` with 4 models: `Persona`, `Conversation`, `Message`, `ApiKey`. The `Conversation.personas` field stores a JSON-stringified array of persona IDs, `Conversation.status` tracks lifecycle (`created`/`running`/`paused`/`stopped`), `Conversation.judgeId` optionally names a judge persona (never a combatant), and `Conversation.scores` holds the accumulated JSON scoreboard (`{rounds, lastJudgedCount, totals, winner?}`). `Message.isJudge` flags judge verdict messages — they're excluded from turn-taking history and the 20-message cap. Messages cascade-delete with their conversation.

### UI

The app is a group chat. `components/app-frame.tsx` puts every page in a messenger layout: conversation list left (`components/sidebar.tsx`), the open page right. On a phone it shows one pane at a time.

- `lib/use-arena.ts`: everything a conversation can do (turns, auto-continue, judge, whisper, voice, human messages), with no styling. Fires a window event, `arena:changed`, that the sidebar listens to
- `components/chat/thread.tsx`: the message list (bubbles, day markers, verdict cards, typing dots). Follows new text only while the reader is at the bottom. The live chat and the replay both use it
- `components/chat/group-chat.tsx`: the live chat's header and message box
- `components/chat/members.tsx`: members panel. Whispering happens here, per member
- `components/chat/face.tsx`: avatars
- `components/chat-stats.tsx`: the Statistics dialog

Each member's colour comes from their place in the cast: a `seat-N` class in `globals.css` sets `--c`, and `.who`, `.face` and `.bubble` derive from it. Those rules sit outside Tailwind's layers on purpose, because the class names are built at runtime and would be purged.

shadcn/ui (new-york style) with Radix primitives in `components/ui/`. Dark by default, light via `ThemeProvider` in `lib/theme-context.tsx`. Path alias `@/*` maps to project root. Noto Color Emoji is in the font stack because older Windows has no glyphs for newer emoji.

### Additional Components

- `lib/matchups.ts` — Instant Matchup presets (personas + topic + mode + optional judge per preset)
- `lib/voice.ts` — Voice Mode: Web Speech API TTS with a deterministic per-persona voice/pitch/rate (hash of persona ID)
- `lib/extract-json.ts` — pulls the first JSON object out of a model response (used by judge + persona-generate routes)

## Key Patterns

- All pages under `app/chat/` and `app/settings/` are client components (`'use client'`)
- Streaming uses raw `ReadableStream` / `TextDecoder` chunked transfer with `AbortController` for cancellation
- The chat page sends API keys from localStorage (key: `agent-arena-keys`) to the server on each request — keys are not stored server-side
- Per-provider base URL overrides live in localStorage `agent-arena-urls` (edited on `/settings`, persisted on successful test) and travel as `apiUrls` in chat/judge/forge/validate request bodies; `resolveProvider(id, baseUrl?)` in `lib/providers/index.ts` applies them via a shallow copy since every provider method reads `this.baseUrl`
- Custom OpenAI-compatible providers: users add `{id: "custom-<slug>", name, url}` entries on `/settings` (stored in localStorage `agent-arena-custom-providers`); `resolveProvider` treats any unknown id WITH a URL as a custom provider via `createOpenAICompatProvider()` (`lib/providers/custom.ts` — `/models` + `/chat/completions`, optional Bearer auth). The server needs no registry — id/url/key arrive per request. Removing a custom provider cleans its key, URL, and `models-<id>` cache
- Prisma client singleton pattern in `lib/db.ts` (cached on `globalThis` in dev to survive HMR)
- Turn orchestration is fully server-side: `/api/chat` loads conversation + personas, runs `TurnManager`, and streams SSE — the client only supplies `conversationId` + `apiKeys` (+ optional `whisper`)
- Whisper Mode: the client arms a `{personaId, note}` pair; the server injects it into the system prompt only when that persona is the next speaker, and the `persona` SSE event's `whispered: true` tells the client to disarm
- Judge auto-rounds are client-triggered: after each `done` event, if unjudged debate messages ≥ combatant count, the chat page calls `/api/chat/judge`
- Orchestration prompts + context knobs (history depth, message cap, opening/turn/style prompts, frequency/presence penalties) live in `lib/conductor.ts`; users edit them in the Prompt Lab on `/settings` (localStorage `agent-arena-conductor`), the chat page sends them as `conductor` with each turn, and the server merges/clamps via `resolveConductor()`. Aborted turns (Pause/disconnect mid-stream) are not persisted
- **Prompt format is "merged-run"** (`TurnManager.buildPrompt`): the speaker's own past turns are raw `assistant` messages (no name prefix); each consecutive run of other voices collapses into ONE `user` message of labeled transcript (`Name: content`); topic line seeds the first user block; the turn instruction (plus per-mode seasoning from `MODE_SEASONING`) rides inside the final user message in brackets. Guarantees strict user/assistant alternation for any persona count — with 2 personas it reduces to the classic backrooms format. Do not add extra trailing messages; that breaks alternation on local chat templates
- Anti-repetition: conductor `frequencyPenalty`/`presencePenalty` (defaults 0.4/0.3) are passed to OpenAI-compatible providers and Ollama (which also gets `repeat_penalty: 1.15`); Anthropic, X.AI, OpenClaw and OpenAI reasoning models don't receive them. Free conversation is the primary use case — keep default prompts conversational, not debate-flavored
- Empty turns are never persisted: `/api/chat` retries once with a lifted token cap (thinking models can burn the budget on reasoning), then errors
- Messages that look like ASCII art (`lib/ascii-art.ts` heuristic) render in monospace with preserved whitespace — never add output scrubbing/cleaning that could mangle art
- `start_arena.bat` / `stop_arena.bat` launch/kill the dev server (user convention: every web app ships these)
- Model dropdowns (persona editor, Instant Matchups) read cached lists from localStorage `models-<provider>` populated by the settings page
- Conversation GET endpoint includes messages (`include: { messages: true }`)
- PATCH routes whitelist allowed fields to prevent mass assignment
- Use `??` (nullish coalescing) instead of `||` for numeric defaults (temperature, maxTokens) to allow explicit 0 values
