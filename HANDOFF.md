# Handoff

## State (2026-12-28)

Everything on the December plan is built, in a stack of 18 pull requests. None is merged yet. Merge them in order, or merge the last one (#19): it contains all of them.

| PR | What |
|---|---|
| #2, #3, #4 | Providers up to date, Next 16 / React 19 / Prisma 7, the group chat look |
| #5, #6 | Thinking lanes and effort, long chats with costs and a budget |
| #7 | 29 more providers |
| #8, #9 | Claude Code, Codex, Grok and Gemini CLI as personas, chats that run on the server |
| #10, #11 | Generate any persona field, change anything while they talk |
| #12, #13 | Fixes from a review of the stack, a limit on local thinking |
| #14 | Web search with sources, MCP servers |
| #15 | A judge that checks facts, the Dynamics page |
| #16 | Branches, compare, tell everyone, stop everything, JSONL and CSV |
| #17 | Voices and podcasts |
| #18 | What local models can do, a different model for everyone in a ready-made group |
| #19 | Fixes from a review of #14 to #18 |

CLAUDE.md says how each part works and what not to break.

## After pulling

```bash
npm ci && npx prisma db push
```

`npm ci` also regenerates the Prisma client. The database only gains tables and empty columns.

## Settings on the server (`.env`, see `.env.example`)

- `SEARXNG_URL`: web search for models whose vendor has none, local ones included
- `mcp.json` (copy `mcp.example.json`), or `ARENA_MCP`: the MCP servers personas may use
- `ARENA_FOLDERS`: folders Claude Code and Gemini CLI personas may read
- `ARENA_HOSTS`: other names the app is opened under

## Not verified live

- OpenAI, X.AI, OpenRouter and OpenClaw with real keys: only against stand-ins that follow their docs
- LM Studio, Grok CLI, Gemini CLI, a real Obsidian or OpenClaw MCP server
- Speech through OpenRouter, NanoGPT, X.AI, ElevenLabs and a real Kokoro server
- The local models in the lineup, other than the pages saying the right thing about them

## Left out on purpose

- Realtime speech-to-speech
- Google's own search: its terms don't allow showing the results to other models
- Whispers as mid-conversation system messages: measured, no gain
- A "do they sound alike" score: it showed nothing on short chats

## Known limits

- An 8B local model is unreliable with a file server unless its effort is at least medium
- "Caved" on the Dynamics page was tuned on two short made-up chats. Treat it as a pointer to turns worth reading
- The first look at the Dynamics page of a very long chat after a restart takes a second or two

## How to verify

```bash
npx tsc --noEmit && npm run lint && npm run build
npm run dev
```

Port 3000 taken? `npm run dev -- -p 3417`. `start_arena.bat` always opens 3000.
