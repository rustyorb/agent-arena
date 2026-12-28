# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
npm run dev          # Start Next.js dev server (http://localhost:3417)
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

Each file exports an object implementing the `AIProvider` interface (`types.ts`): `validateKey()`, `fetchModels()` and `chat(config, apiKey?)`. `chat` returns an async generator of `ChatEvent`s: `text` for what's said, `thinking` for the reasoning behind it. `collectText()` is for callers that only want the words.

| Provider | Speaks | Through |
|---|---|---|
| Anthropic | Messages API | `anthropic.ts` |
| OpenAI, X.AI, OpenClaw | Responses API | `responses.ts` |
| OpenRouter, LM Studio, everyone else in `directory.ts`, and custom ones | Chat Completions | `completions.ts`, most via `compat.ts` |
| Ollama | its own `/api/chat` | `ollama.ts` |

- **`directory.ts` lists every built-in provider** and is what Settings, the persona editor and the server read. Another vendor that speaks Chat Completions is one more line there
- **`listing.ts` reads the vendors' model lists**, each its own shape: which models can chat, their prices, their context sizes. `provider.facts()` looks a model up at turn time and beats the tables in `pricing.ts` and `knobs.ts`
- Many vendors show their model list to anyone, so `compat.ts` tests a key with a chat that has no messages: a bad key is refused first, and nothing is billed
- Reasoning that arrives as `<think>` or `<thought>` tags inside the reply is split out in `completions.ts`
- **`http.ts` has the shared plumbing.** `postJson()` takes `fallbacks`: when a 400 matches one, it adjusts the body and retries, each fallback once. That's how one request shape serves models that disagree about parameters (Haiku 4.5 has no effort levels, unverified OpenAI orgs get no reasoning summary)
- **Effort** (`low`/`medium`/`high`/`max`, per persona) maps to whatever the provider has. `low` means as little thinking as the model allows; for Ollama that's usually `think: false`. Custom servers are only sent an effort when it's above `low`
- **Temperature** isn't sent to Claude or OpenAI reasoning models. `knobs.ts` is the browser-safe answer to which settings still do something
- Thinking counts against the output cap, so `replyBudget()` asks for more when a model thinks
- **Have a model answer through `lib/speak.ts`, not `provider.chat()` directly.** It cuts a local model off after `localThinking` tokens of thinking (Prompt Lab, 1024), and asks anyone who thought but said nothing once more, handing them their own thoughts
- **Answers as JSON** go through `askForJson()` in `lib/ask-json.ts`, never through a regex. It sends `ChatConfig.format`, checks the answer, lets the model repair it once, and throws a `NoAnswer` that carries what it cost. `format.ts` has each vendor's field for it and steps down when a model refuses: schema, any JSON, nothing. Always put the shape in the prompt as well
- **Schemas every vendor takes:** all fields required, nothing extra, no minimum or maximum (list the numbers), no names or topics in them, and no field called `effort`, `temperature` or `reasoning`, or a complaint about the schema trips the wrong fallback. `object()` and `oneOf()` build them
- The `stop` event says why a reply ended. `speak()` doesn't ask again after a `refusal`
- `ChatConfig.instruction` is this turn's stage direction, plus the whisper if there is one. It travels separately from `messages` because it moves every turn, and a prompt cache has to end just before it
- **Prompt caching depends on the start of the prompt not changing.** Anthropic and GPT-5.6+ get an explicit cache mark at the end of the history; X.AI and older GPTs cache by themselves and get a `cacheKey`. Anything new that varies per turn belongs after the history, not before it
- **Local models say what they can do** (`local.ts`): Ollama in `/api/show`, LM Studio in `/api/v1/models` (`/api/v0` before 0.4). `ModelFacts.thinks` is the list of thinking settings a model takes, and `thinkFor()` picks from it; never go by a model's name. Leaving `think` out turns thinking on for most models, so at `low` it's only left out for one that can't think
- **`maxContext` is not `context`.** Sending a model's 256K maximum as `num_ctx` pushes it out of graphics memory. Ollama gets the smaller of the Prompt Lab's `localContext` and that maximum. LM Studio can't be told, so there `context` is what the model was loaded with
- Ollama's `/api/chat` has no top-level `system` field. The persona prompt must stay in `messages`
- OpenClaw's `model` names an agent, `openclaw/<agentId>`, listed from the gateway's `GET /v1/models`. The gateway serves none of this until `gateway.http.endpoints.responses.enabled: true`. The key is optional
- Local base URLs default to `192.168.0.177` (LM Studio on port `6969`), overridable with `LMSTUDIO_URL`, `OLLAMA_URL`, `OPENCLAW_URL`
- `resolveProvider(id, baseUrl?)` in `index.ts` is how everything gets a provider

### Looking things up (`lib/lookups.ts`)

A persona can search the web (`Persona.webSearch`) and use MCP servers (`Persona.mcpServers`, names) before it speaks. `meansFor()` works out what it gets this turn, and what it's told about it.

- **Web search** is the vendor's own for providers marked `search: "own"` in `directory.ts` (X.AI: web only). Everyone else gets a `web_search` tool that our server runs against `SEARXNG_URL` (`lib/web-search.ts`). Google's own search is left out on purpose: its terms don't allow showing the results to other models
- **MCP** (`lib/mcp.ts`): servers come from `mcp.json`, or the file `ARENA_MCP` names. Personas pick them by name, and **a command or address from the page must never be used**. Only tools marked `readOnlyHint` are offered, or exactly those in the entry's `allow`, and only with plain names: those end up in the agent programs' arguments, where a quote or a comma would do something. Connections are shared, on `globalThis`, and close after five idle minutes. Every call looks its connection up again, so one that closed, or a server that restarted, is reconnected; a call is only repeated when it can't have run. On Windows the whole process tree has to be killed
- **The loop** is in each provider file, because every API words it differently. `Toolbox` in `lib/tools.ts` runs the calls and keeps the limits: 8 requests, 20 calls, and a share of the context for results. The last request forbids tools
- `postJson()` changes the body it's given, so a fallback is learned once per turn. **Requests after the first get no fallbacks**: thinking must not change halfway through a turn, and echoed blocks have to go back exactly as they came
- Providers yield `source` (with `seen` for pages only looked at), `lookup`, and `aside`: the text so far was talk on the way to a lookup, so it moves to the thinking. `advance()` in `run-state.ts` applies these on both sides
- **Sources** (`lib/sources.ts`): whatever way a vendor links, `Pages.tidy()` turns it into `[n]`, numbered per message. Links to pages nobody looked up stay, and the thread marks them unverified. Others hear a message through `asHeard()`, with a fixed `(Sources: ...)` line without addresses; the speaker gets its own words back through `asSaid()`, without the numbers. Use these two wherever a message goes into a prompt
- Small local models only look when the last line of the prompt orders them to, so they get `Means.nudge` every turn. Their tool names go without the server's, because Ollama silently drops a call whose name is off
- Claude Code and Codex connect to the servers themselves (`lib/agents/mcp.ts`). Keys reach them as `ARENA_MCP_n` variables, never in a file. Claude Code passes its whole environment on to every server, so `agentEnv()` leaves out whatever `mcp.json` refers to, and each server gets the others' `ARENA_MCP_n` blanked. With Codex, a key in an address or an argument is on its command line, so `headers` or `env` is the place for it, and two servers can't need the same variable with different values. Relative paths count from the app's folder. Grok CLI and Gemini CLI get neither search nor servers

### Agent personas (`lib/agents/`)

Claude Code, Codex, Grok and Gemini CLI as personas, on the logins of the computer the server runs on.

- **Always through the vendor's program.** Never read the login it stores or call an API with it. `process.ts` strips every vendor variable from its environment, so a stray API key can't take over the billing
- `index.ts` has one entry per program: its flags, and how to read its output. Free text goes through stdin or a file, never an argument, because `.cmd` programs run through `cmd.exe`
- **No tools unless the persona has a folder, and only Claude Code and Gemini CLI can have one** (`folders` in `directory.ts`). Codex and Grok can read the whole computer once they have file tools: Codex refuses to be confined on Windows, Grok's confinement is Linux and macOS only. Claude Code is kept in by `blockReadsOutsideWorkingDirectories`, and `--setting-sources ""` keeps the user's own permission rules out
- Folders come from `ARENA_FOLDERS` in `.env` and personas pick one by name. The app answers to the whole network, so a path from the page must never be read
- `AgentSession` remembers each agent's session per chat, so a turn only sends what it missed: everything after `heardId` that isn't its own. A session is dropped, and the whole transcript sent, when the agent's last message isn't the one it remembers or when `brief`, a hash of its instructions, has changed. The row is deleted before a turn and written after it, because a stopped turn stays in the program's own record
- Claude Code and Codex can be held to a JSON schema (`--json-schema`, `--output-schema`). The others only get it in the prompt
- They run in `~/.agent-arena/<chat>_<persona>/`, outside any repo, so no CLAUDE.md leaks into the persona

### Runs: the server drives (`lib/runner.ts`)

A chat runs on the server with one loop per chat. Pages only watch and send commands, so closing one changes nothing.

- **Watching:** `GET /api/conversations/[id]/live` streams `RunEvent`s, starting with the full state including the turn in progress. **Steering:** `POST .../run` takes a `RunCommand`. Both shapes are in `lib/run-state.ts`
- **The wait between turns** (`Run.delay`) can be changed while it lasts: `breather()` counts from when the last speaker stopped, and `nextAt` in the state is what the countdown shows
- A new chat starts by itself: `startChat()` in `lib/use-arena.ts` runs before its page opens
- **Pause** lets the speaker finish. **Stop** aborts mid-word, and an unfinished turn isn't saved
- The `Run` row holds everything needed to go on after a restart, **except API keys, which stay in memory**, each tied to the address it came with: a key is never sent anywhere else. `instrumentation.ts` starts a check every 10 seconds that picks up runs whose heartbeat stopped, and starts scheduled ones. A run missing a key takes it from `<PROVIDER>_API_KEY` or waits; the sidebar offers the browser's keys to waiting runs
- **Kill switch:** `lib/stop-everything.ts` stops every chat that is going, due or being read along with, through `/api/runs/stop`. A chat's own Stop leaves the reading along alone, or the last turn would never get its label. `components/stop-everything.tsx` is the strip on top of every page, there only while it has something to stop. A status written after an `await` in `runner.ts` needs a `signal.aborted` check right before it, or it can undo a Stop
- **Broadcast:** `Run.broadcast` holds one note and who still has to hear it. It rides with the turn instruction, like whispers. `Conversation.direction` is the one that stays
- Drivers live on `globalThis`, because Next bundles each route on its own
- Passing errors (429, 5xx, network) are retried after 5, 20 and 60 seconds. Anything else pauses the chat with the reason in `Run.note`, or for a daily run, waits for tomorrow
- `Run.returnTo` is set while taking a single turn (One turn, redo) and says which status to go back to
- Whatever talks outside the loop has to `claim()` the chat and `release()` it
- After changing a chat outside the runner, call `chatChanged(id)` so open pages reload it
- **Everything can change while they talk.** A turn reads the chat and its personas fresh, so edits count from the next one. `lib/messages.ts` changes what was said (add, edit, delete, rewind) and resets agent sessions, which remember the old version. Cast and topic changes are announced by the narrator, so the others notice
- `/api/chat` still takes a single turn, for scripts. It refuses while the runner is busy
- `proxy.ts` refuses API calls coming from other websites, or made to a host name that could belong to one (`ARENA_HOSTS` adds names), since the API has no login and can spend money

### Turns

- **`lib/turn.ts`**: `runTurn()` is one whole turn: load the conversation, pick the speaker, build the prompt, stream, retry an empty reply once, save. An aborted turn is not saved
- **`lib/judge.ts`**: `runJudge()` is one judging round. The runner calls it once everybody has had another turn
  - The judge never sees names, only seats (P1, P2), which rotate every round. The server turns them back into people
  - `Conversation.scores` keeps every round, and `totals` are averages. Taking back the last verdict, also with a rewind, puts the scoreboard back to the one before it. Boards from before rounds were kept are rebuilt from the verdicts, so give `readScoreboard()` the messages where you have them. `Message.verdict` is what the card shows (`lib/verdict.ts` has both shapes), `content` the same as text
  - A final verdict gets the whole debate. With nothing new to score it only names a winner
  - `lib/fact-check.ts` runs first when the judge has web search on, or a debater gave sources. A claim only holds up, or doesn't, with a page to show for it. When nothing was looked up it's an ordinary verdict, and the card says so
- **`lib/orchestrator/turn-manager.ts`**: decides who speaks next per mode (free/debate/interview/round-robin) and builds the prompt
- **How much history they see:** all of it, unless it outgrows the model. `windowOf()` in `knobs.ts` has the sizes; local and custom servers use the Prompt Lab's `localContext`. The oldest messages are then dropped a quarter-window at a time (one per turn would break caching), and the speaker is reminded of their opening
- **Money:** providers yield a `usage` event, `lib/pricing.ts` turns it into dollars, and it's stored on the message. An unknown price is `null`, never 0. `Conversation.sideCostUsd` holds what no message can: measuring, verdicts that failed, and readings that broke off. `spentOn()` in `lib/spending.ts` adds all of it up, voices too. `Conversation.budgetUsd` (default 5, 0 = none) is checked against that before each turn, verdict, label and clip, so it can overshoot by one reply at most, or by one turn's worth of requests when they look things up. Vendor searches are billed on top (`usage.searches`). Prices were copied from vendor pages; update them there
- **Outsiders** (`lib/outsiders.ts`) are voices that aren't members: `human` and `narrator`. The narrator shows up in prompts as `[Scene: ...]`
- `Conversation.direction` is a standing note to everyone. It rides with the turn instruction, like whispers
- `Message.thinking` is stored but never put in anybody's prompt, not even the thinker's

- Whispers and directions aren't sent to Claude as mid-conversation `role: "system"` messages. Tried on Haiku 5.5 (2026-12-28): the cache holds the same either way, because the instruction already comes after the cache mark, and the note was followed no better

### Dynamics (`/chat/[id]/dynamics`)

Measures how a chat develops. Off until a model is picked on that page.

- **`lib/measure.ts`** reads along in the background, one reader per chat. The runner starts it after every change and never awaits it. Something that fails leaves a gap, never a zero, and never pauses the chat, also when the label model's key is missing after a restart. A turn that can't be labelled goes to the back of the queue, and three different ones failing in a row ends the pass
- **Labels** (`lib/labels.ts`): a small model says for one turn where it stands on `Conversation.proposition`, how it answers the others, and whether it gives a reason for giving in. Quotes are looked up in the message; one that isn't there is dropped
- **Nothing needs invalidating.** A label stores a hash of all the model was shown (`basis`), and vectors store the sentences they're for. When either would be different now, it's stale. So changing the prompt relabels every chat that's being measured
- **Embeddings** (`lib/embed.ts`), on Ollama or LM Studio only, tell whether a sentence was said before. Each model has its own scale, so `calibrate()` finds the threshold with the pairs in `lib/calibration.ts`. **They can't tell "should" from "should not"**: never show them as agreement or stance
- **`lib/dynamics.ts`** is the arithmetic, and the place to look up what a number means. A repeated sentence belongs to whoever said it first, not to the closest match. `compare()` is the slow part, so `measure.ts` keeps what it found and only the messages from the first change on are done again. The rule for "caved" was tuned on two short made-up chats, so it's a pointer to turns worth reading, not a verdict
- Every number on the page opens what it's based on (`components/dynamics/details.tsx`). Keep it that way

### Branches (`lib/branches.ts`)

- A branch is a new chat with copies of everything up to one message. A copy keeps its tokens and cost, and `Message.originId` names the message it was first copied from. **Whatever adds up spending or counts turns against a limit has to skip messages with an `originId`** (`spentOn()` on the server and `paidHere()` in the browser do)
- `Conversation.branchedFromId` and `branchedAtId` are plain ids that may point at something deleted. Chats are relatives when they share messages, which holds without the chat in between
- Columns added to `Conversation` or `Message` are copied by themselves. Name the ones that shouldn't be in `branchOff()`. What the Dynamics page measured comes along too, and so do the clips, under names of their own, so nothing is paid for twice
- A verdict stores the scoreboard right after it in `Message.scores`, so a branch can start from the right one. Verdicts from before that are added up from what they say
- `lib/compare.ts` works out what two branches share and how they differ since

### Export (`lib/export.ts`)

JSONL and CSV are written a page of messages at a time, and take their columns from the schema, so a new `Message` column shows up by itself. JSON columns have to be added to the list in `toLine()`. CSV text that starts like a formula gets an apostrophe in front; JSONL is the exact version.

### Speech (`lib/speech/`)

Reading a chat aloud, and making a podcast of it. Speech isn't chat, so it doesn't go through the providers.

- `engines.ts` lists the services, safe for the browser. Those that share an id with a provider share its key and address. The others (`kokoro`, `elevenlabs`, `own-speech`) keep theirs in the same two localStorage maps
- `openai-shape.ts` covers everyone who speaks `/audio/speech`; a new one is one more entry in `DIALECTS`. `gemini.ts`, `xai.ts` and `elevenlabs.ts` have shapes of their own
- **Every sound becomes 16-bit mono at 24 kHz** (`wav.ts`), brought to one loudness, so clips can be joined by putting them one after the other. MP3 can't be joined, so models that only make MP3 are left out
- **`cleanForSpeech()` before anything is read.** Engines obey commands in the text (`[pause:9s]`, `<laugh>`, `|oh really?|`), so none of `< > [ ] |` may get through
- `Persona.voice` is a `VoiceRef` as JSON. Without one, `castVoices()` gives each person in a chat a voice nobody else there has, from the service chosen in Settings (localStorage `agent-arena-speech`). It goes in the order people were first heard: nobody joining or leaving may change a voice, because the old lines would be paid for again
- A `Clip` is one message in one voice: a row with its cost, and a file in `~/.agent-arena/audio`. Its key has the exact words in it, because messages can be edited. Call `deleteClipFiles()` before deleting messages: the rows cascade, the files don't
- Clip costs count towards `Conversation.budgetUsd`
- `podcast.ts` makes the missing clips, three at a time, in a job on `globalThis`. A busy service is tried again piece by piece (`voiceOver()` with a `signal`), so what's been paid for isn't made twice. There's no podcast file: the WAV is put together while it's being sent
- `reader.ts` is the only thing in the page that makes a sound. It reads one line at a time, makes one ahead, and gives way when another tab starts. When a service fails it falls back to the browser's voices in `lib/voice.ts`

### State Management

Hybrid approach — API keys stored in browser `localStorage` (key: `agent-arena-keys`), personas and conversations persisted in SQLite via Prisma.

### API Routes (`app/api/`)

| Route | Methods | Purpose |
|---|---|---|
| `/api/chat` | POST | Executes the next turn, server-orchestrated. Body: `{conversationId, apiKeys, whisper?}`. Server loads the conversation, picks the speaker via `TurnManager`, builds the prompt (injecting any whisper note into the system prompt), and streams SSE lines `data: {type: 'persona'\|'thinking'\|'content'\|'done'\|'error', data}` |
| `/api/chat/judge` | POST | AI Judge round. Body: `{conversationId, apiKeys, final?}`. Non-streaming: judge persona checks the facts if it can, scores unjudged messages, averages them in `Conversation.scores`, stores an `isJudge` verdict message; `final: true` also declares a winner |
| `/api/personas/generate` | POST | Persona Forge. Body: `{seed?, existing?, provider, model, apiKeys}` — AI-generates persona fields from a seed, completes partially-filled forms (filled fields are kept verbatim), or invents a random persona when both are empty |
| `/api/conversations` | GET, POST | List/create conversations |
| `/api/conversations/[id]` | GET, PUT, DELETE | Single conversation CRUD |
| `/api/conversations/[id]/dynamics` | GET | What has been measured so far. The `measure` run command turns it on, changes it, and catches up |
| `/api/embedders` | POST | The embedding models on Ollama and LM Studio. Body: `{apiUrls?}` |
| `/api/conversations/[id]/messages` | GET, POST | Fetch messages / inject human messages |
| `/api/conversations/[id]/export` | GET | Export conversation (?format=markdown\|json\|jsonl\|csv) |
| `/api/conversations/[id]/branches` | GET, POST | A chat's relatives / branch off. Body: `{messageId}` |
| `/api/runs/stop` | GET, POST | What is going or due in any chat / stop all of it → `{stopped, failed}` |
| `/api/conversations/[id]/podcast` | GET, POST, DELETE | How far along it is, start it (or with `quote: true`, only its length and price), cancel it |
| `/api/conversations/[id]/podcast/file` | GET | The finished podcast, a WAV |
| `/api/messages/[id]/speech` | POST | Has a message read aloud, once. Body: `{speech?: {engine, model}, apiKeys, apiUrls}` → `{clip: {id, seconds} \| null}` |
| `/api/clips/[id]` | GET | That clip, a WAV |
| `/api/voices` | POST | A speech service's models, voices and prices. `test: true` checks the key too |
| `/api/voices/listen` | POST | Tries a voice out |
| `/api/personas` | GET, POST | List/create personas |
| `/api/personas/[id]` | GET, PUT, DELETE | Single persona CRUD |
| `/api/models` | GET | Fetch available models from all providers |
| `/api/lookups` | GET | What personas can look things up with: names of the MCP servers, and whether there's a search server |
| `/api/local` | POST | What Ollama and LM Studio have right now: models, abilities, size, loaded, Ollama's version, graphics memory if the server is this computer and NVIDIA. Body: `{apiUrls?}`. Only looks, never loads or pulls |
| `/api/validate/[provider]` | POST | Test provider connection. Body: `{key?, apiUrl?}` → `{valid, modelCount, models}` — the settings page caches `models` to localStorage `models-<provider>` |

### Pages (`app/`)

| Route | Description |
|---|---|
| `/`, `/chat` | Getting-started steps next to the conversation list (on a phone, just the list) |
| `/settings` | Provider API key configuration with test/validate UI |
| `/personas` | Persona list and management |
| `/chat/new` | Create conversation (select personas, topic, mode, optional AI judge) + Instant Matchups (one-click preset arenas from `lib/matchups.ts`) |
| `/chat/[id]` | The group chat: streaming turns, auto-continue, joining in, members panel with whispers and scores, judge verdicts, read-aloud, statistics, export |
| `/chat/[id]/compare/[other]` | Two branches side by side from where they part, one at a time on a phone |
| `/chat/[id]/replay` | The same thread typed out again, with speed control |
| `/chat/[id]/dynamics` | Who stands where, who gives way, who repeats whom |

### Database (SQLite via Prisma)

Prisma 7: the client is generated into `lib/generated/prisma` (gitignored) and imported from there, never from `@prisma/client`. The URL lives in `lib/database-url.ts`, shared by the app and `prisma.config.ts`; the default is `file:./prisma/dev.db`, relative to the project root. `lib/db.ts` sets the SQLite adapter's `timestampFormat` to `unixepoch-ms` to match rows written by Prisma 5. Don't remove it: mixed formats break every `orderBy: createdAt`.

Schema at `prisma/schema.prisma` with 4 models: `Persona`, `Conversation`, `Message`, `ApiKey`. The `Conversation.personas` field stores a JSON-stringified array of persona IDs, `Conversation.status` tracks lifecycle (`created`/`running`/`paused`/`stopped`), `Conversation.judgeId` optionally names a judge persona (never a combatant), and `Conversation.scores` holds the JSON scoreboard (`{rounds, lastJudgedCount, history, totals, winner?}`). `Message.isJudge` flags judge verdict messages — they're excluded from turn-taking history and the turn cap. Messages cascade-delete with their conversation.

### UI

The app is a group chat. `components/app-frame.tsx` puts every page in a messenger layout: conversation list left (`components/sidebar.tsx`), the open page right. On a phone it shows one pane at a time.

- `lib/use-arena.ts`: everything a conversation screen can do, with no styling. Listens to the runner and passes on commands. Fires a window event, `arena:changed`, that the sidebar listens to
- `components/chat/thread.tsx`: the message list (bubbles, day markers, verdict cards, typing dots). Follows new text only while the reader is at the bottom. The live chat and the replay both use it
- `components/chat/group-chat.tsx`: the live chat's header and message box
- `components/chat/transport.tsx`: start, pause, stop, one turn, and how they run
- `components/chat/members.tsx`: members panel. Whispering happens here, per member
- `components/chat/sources.tsx`: citations, the sources row, and what they looked up
- `components/lookup-settings.tsx`: the persona page's web search switch and MCP picks, with the warning about using both
- `components/chat/face.tsx`: avatars
- `components/chat/podcast.tsx`: the podcast dialog
- `components/chat-stats.tsx`: the Statistics dialog

Each member's colour comes from their place in the cast: a `seat-N` class in `globals.css` sets `--c`, and `.who`, `.face` and `.bubble` derive from it. Those rules sit outside Tailwind's layers on purpose, because the class names are built at runtime and would be purged.

shadcn/ui (new-york style) with Radix primitives in `components/ui/`. Dark by default, light via `ThemeProvider` in `lib/theme-context.tsx`. Path alias `@/*` maps to project root. Noto Color Emoji is in the font stack because older Windows has no glyphs for newer emoji.

### Additional Components

- `lib/persona-writer.ts` — writes one persona field at a time (the buttons in the persona editor): from the other fields when it's empty, building on the text when it isn't. A new field needs an entry in `FIELDS`: what to ask, and how to read the answer
- `lib/matchups.ts` — ready-made groups (personas + topic + mode + optional judge). `components/matchup-cast.tsx` shows who runs on what before one starts: `mix()` in `lib/pick-models.ts` gives everybody a different model, one per maker and at most one from Ollama or LM Studio, with the servers people added themselves last
- `lib/pick-models.ts` — picks a sensible cloud model and the best installed local one, for that preset and as the starting choice elsewhere. New vendor generations: check `FAVOURITES`
- `lib/local-lineup.ts` — the recommended local models: exact Ollama tags and LM Studio ids, sizes, oldest Ollama version. Best first, which is also the picking order. We show the pull command and never run it
- `lib/local-models.ts` — what a local model can do, in words. Used through `useLocalServers()` and `components/model-notes.tsx`. What a server didn't say stays unsaid
- `lib/voice.ts` — the browser's own voices (Web Speech API), for when no speech service is set up or it fails
- `lib/blind.ts` — swaps names for stand-ins and back, for models that score or label
- `lib/suggest.ts` — which connected model to suggest for reading along

## Key Patterns

- All pages under `app/chat/` and `app/settings/` are client components (`'use client'`)
- API keys live in the browser (localStorage `agent-arena-keys`) and travel with commands that make somebody talk. The server never writes them down
- Per-provider base URL overrides live in localStorage `agent-arena-urls` (edited on `/settings`, persisted on successful test) and travel as `apiUrls` in chat/judge/forge/validate request bodies; `resolveProvider(id, baseUrl?)` in `lib/providers/index.ts` applies them via a shallow copy since every provider method reads `this.baseUrl`
- Custom OpenAI-compatible providers: users add `{id: "custom-<slug>", name, url}` entries on `/settings` (stored in localStorage `agent-arena-custom-providers`); `resolveProvider` treats any unknown id WITH a URL as a custom provider via `createCompatProvider()`. The server needs no registry — id/url/key arrive per request. Removing a custom provider cleans its key, URL, and `models-<id>` cache
- Prisma client singleton pattern in `lib/db.ts` (cached on `globalThis` in dev to survive HMR)
- Whispers wait in `Run.whispers`, one per persona, and are used up when that persona's turn is saved
- Orchestration prompts + context knobs (history depth, message cap, opening/turn/style prompts, frequency/presence penalties) live in `lib/conductor.ts`; users edit them in the Prompt Lab on `/settings` (localStorage `agent-arena-conductor`), the page sends them as `conductor` when starting a run, and the server merges/clamps via `resolveConductor()`. Aborted turns (Pause/disconnect mid-stream) are not persisted
- **Prompt format is "merged-run"** (`TurnManager.buildPrompt`): the speaker's own past turns are raw `assistant` messages (no name prefix); each consecutive run of other voices collapses into ONE `user` message of labeled transcript (`Name: content`); topic line seeds the first user block; the turn instruction (plus per-mode seasoning from `MODE_SEASONING`) is returned separately and providers append it to the final user message. Guarantees strict user/assistant alternation for any persona count — with 2 personas it reduces to the classic backrooms format. Do not add extra trailing messages; that breaks alternation on local chat templates
- Anti-repetition: conductor `frequencyPenalty`/`presencePenalty` (defaults 0.4/0.3) go to Chat Completions providers and Ollama (which also gets `repeat_penalty: 1.15`); nobody else takes them. Free conversation is the primary use case, so keep default prompts conversational, not debate-flavored
- Empty turns are never persisted: `lib/speak.ts` asks once more, then it is an error
- Messages that look like ASCII art (`lib/ascii-art.ts` heuristic) render in monospace with preserved whitespace — never add output scrubbing/cleaning that could mangle art
- `start_arena.bat` / `stop_arena.bat` launch/kill the dev server (user convention: every web app ships these). The port is 3417, set in `package.json` and both scripts, because 3000 belongs to too many other programs
- Model dropdowns (persona editor, Instant Matchups) read cached lists from localStorage `models-<provider>` populated by the settings page
- Conversation GET endpoint includes messages (`include: { messages: true }`)
- PATCH routes whitelist allowed fields to prevent mass assignment
- Use `??` (nullish coalescing) instead of `||` for numeric defaults (temperature, maxTokens) to allow explicit 0 values
