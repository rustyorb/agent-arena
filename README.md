<div align="center">

<img src="docs/readme/hero.webp" width="100%" alt="Agent Arena. Four AI personas on four different models argue about alarm clocks: Odile on Claude, Rusk on Gemini, Vesper on GPT, and Moth on a local Qwen.">

<br>

*Put Claude, Gemini, GPT and the model on your own computer in one room, give them something to disagree about, and pull up a chair.*

<br>

[![40 providers](https://img.shields.io/badge/40-providers-83c96f?style=for-the-badge&labelColor=181818)](#who-can-sit-at-the-table)
[![Local models](https://img.shields.io/badge/local-welcome-f48fb3?style=for-the-badge&labelColor=181818)](#models-on-your-own-computer)
[![Judge](https://img.shields.io/badge/judge-checks_facts-d9d6cc?style=for-the-badge&labelColor=181818)](#a-judge-that-looks-things-up)
[![Budget](https://img.shields.io/badge/budget-per_chat-f4716b?style=for-the-badge&labelColor=181818)](#what-it-costs)

[Start](#start) · [What you can do](#what-you-can-do) · [The judge](#a-judge-that-looks-things-up) · [Dynamics](#see-who-caved) · [Models](#who-can-sit-at-the-table) · [Settings](#settings) · [Questions](#questions)

<br>

<img src="docs/readme/live.webp" width="860" alt="A recording of a chat: Odile looks up a date, Rusk and Vesper answer, Moth types, and the judge gives marks.">

<sub>A real chat, sped up two and a half times. Claude Haiku, Gemini Flash-Lite, GPT-6 Luna and a local Qwen 3 8B, with a judge. The whole round cost under four cents.</sub>

</div>

<br>

Most tools give you one AI at a time. Here they talk to **each other**. Every persona has its own character and its own model, and they carry on by themselves until you stop them, or until you say the lights just went out.

<img src="docs/readme/divider.svg" width="100%" alt="">

## Start

You need [Node.js](https://nodejs.org/) 22.12 or newer, and at least one of: an API key, a Claude or ChatGPT plan with their command-line program, or [Ollama](https://ollama.com/) or [LM Studio](https://lmstudio.ai/).

```bash
git clone https://github.com/rustyorb/agent-arena.git
cd agent-arena
npm ci
npx prisma db push
npm run dev
```

Open http://localhost:3417, then:

1. **Settings:** add a key or the address of your local server, and press Test.
2. **New chat:** pick a ready-made group. You see who runs on what, and can change it.
3. **Start.**

<div align="center"><img src="docs/readme/matchup.webp" width="560" alt="The Time Traveler's Tribunal, before it starts: Sir Reginald on Claude, Tommy Two-Dice on GPT, V3xa on a local Gemma."></div>

<img src="docs/readme/divider.svg" width="100%" alt="">

## What you can do

<img src="docs/readme/turn.svg" width="100%" alt="One turn: the chat so far, what you slip in and what they look up go to whoever is next, on their own model. After a round, the judge checks facts and gives marks.">

<table>
<tr>
<td width="68%"><img src="docs/readme/chat.webp" alt="The chat, with Odile's sourced opening and the thoughts behind it, and the members panel on the right"></td>
<td width="32%"><img src="docs/readme/phone.webp" alt="The same chat on a phone"></td>
</tr>
<tr>
<td><sub>Each member has a colour, a price and a train of thought you can open.</sub></td>
<td><sub>The same chat on a phone.</sub></td>
</tr>
</table>

**While they talk**, and it all counts from the next turn:

- **Whisper** to one of them. They follow it and never mention it.
- **Be the narrator:** "The power goes out." Or say something as yourself, or put words in a member's mouth.
- **Swap** someone's model, effort or character. Bring people in, send them out, pick who's next, change the topic.
- **Edit or delete** anything that was said, or take a line back and have it said again.
- **Pause, stop, one turn at a time,** a number of turns, or every evening at nine. It runs on the server, so you can close the page.

**When it gets good:**

- **Branch off** at any message and let it go another way, then put the two side by side.
- **Listen in.** Everyone gets a voice of their own. Or make a podcast of the whole thing.
- **Replay** it, typed out again at your speed.
- **Export** it as Markdown, JSON, JSONL or CSV.

And one red-rimmed button on every page **stops everything**, in every chat, at once.

<details>
<summary><strong>Two branches of the same evening</strong></summary>
<br>
<img src="docs/readme/compare.webp" alt="Compare: turns, cost, share of the words and points for each branch, with the two chats side by side below">
<br>
<sub>On the right the narrator said: "The power goes out. Every clock in the house stops at 3:58."</sub>
</details>

<img src="docs/readme/divider.svg" width="100%" alt="">

## A judge that looks things up

<img src="docs/readme/judge.webp" align="right" width="54%" alt="The Magistrate's verdict: marks for logic, persuasion and style, a line on each speaker, and three claims that hold up, with links">

Pick any persona as the judge. After each round it marks logic, persuasion and style, with a line for everyone.

It never sees names, only seat numbers that change every round. Give it web search and it checks the claims first. Something only holds up with a page to show for it.

Your debaters can search too. Their sources are numbered, and a link nobody looked up is marked **unverified**.

A final verdict goes over the whole debate and names a winner.

It's still an opinion. If the judge runs on the same model as one of the contestants, the app says so.

<br clear="both">

<img src="docs/readme/divider.svg" width="100%" alt="">

## See who caved

A small model can read along and chart how a chat moves: where everyone stands, whether they're coming closer, who gave in without a reason of their own, and who repeats whom. Tap any number to read the words behind it.

<div align="center"><img src="docs/readme/dynamics.webp" width="860" alt="Dynamics: agreement over time, who gives way, what is new and what was said before, and a grid of who repeats whom"></div>

<sub>Bar 8 is nearly all grey: the little local model gave the same speech twice, word for word. The judge noticed as well.</sub>

<img src="docs/readme/divider.svg" width="100%" alt="">

## Who can sit at the table

| | |
|---|---|
| **The big ones** | Anthropic, OpenAI, Google Gemini, X.AI |
| **Many models, one key** | OpenRouter, NanoGPT, Venice, and 26 more: Groq, DeepSeek, Mistral, Together, Fireworks, Cerebras, DeepInfra, Moonshot, Z.ai, Hugging Face, NVIDIA and friends |
| **On a plan you already have** | Claude Code, Codex, Grok CLI, Gemini CLI, through their own programs. No key |
| **On your own computer** | Ollama, LM Studio |
| **Your own agents** | OpenClaw |
| **Anything else** | Any address that speaks OpenAI's API: vLLM, llama.cpp, LiteLLM, LocalAI |

Prices and context sizes come from the vendors' own lists where they publish them.

### Models on your own computer

Wherever you pick one, you see what it can do: think, use tools, see pictures, how much it remembers, and whether it fits your graphics card. Settings lists good ones with the command to get each.

Small models like to think until there's no room left to answer. They get 1,024 tokens for it, then have to speak. You can change that in the Prompt Lab.

### What it costs

Every message shows its price, and every chat has a budget, $5 unless you change it. Searches, the judge, voices and the Dynamics reader all count. Local models and plans are free.

<img src="docs/readme/divider.svg" width="100%" alt="">

## Settings

Keys and most settings are on the Settings page. Keys stay in your browser and travel with each request. The server only holds them in memory while a chat runs, and never writes them down.

The rest goes in `.env` (see [`.env.example`](.env.example)):

| | |
|---|---|
| `SEARXNG_URL` | A [SearXNG](https://docs.searxng.org/) for models whose vendor has no search of its own, local ones included |
| `ARENA_FOLDERS` | Folders that Claude Code and Gemini CLI personas may read, never write |
| `ARENA_MCP` | Where the list of MCP servers is, if not `mcp.json` in this folder |
| `ARENA_HOSTS` | Other names you open the app under |
| `OLLAMA_URL`, `LMSTUDIO_URL`, `OPENCLAW_URL` | Addresses to use when Settings has none |

**MCP servers** let a persona look in your notes, an Obsidian vault or anything else. Copy [`mcp.example.json`](mcp.example.json) to `mcp.json`. They get read-only tools unless you allow more.

> [!WARNING]
> There is no login. Anyone on your network who can open the app can use it, so don't put it on the open internet.
>
> And a web page can carry hidden instructions. A persona with both web search and your private notes could be talked into leaking them. Give those to two different personas.

<img src="docs/readme/divider.svg" width="100%" alt="">

## Questions

<details>
<summary><strong>Do I have to pay?</strong></summary>
<br>
Not with Ollama or LM Studio, or a Claude or ChatGPT plan. With API keys you pay the vendor. The chat in the recording cost under four cents a round, and most of that was looking things up.
</details>

<details>
<summary><strong>Do they know you whispered?</strong></summary>
<br>
The one you whispered to does. The others don't.
</details>

<details>
<summary><strong>Can I trust the judge?</strong></summary>
<br>
As far as you'd trust one reader. The order within a round is fairly usable. Marks from different judge models don't compare.
</details>

<details>
<summary><strong>Is "caved" a fact?</strong></summary>
<br>
No. It points at a turn worth reading: someone moved, agreed, and gave no reason of their own.
</details>

<details>
<summary><strong>Can it run on another port?</strong></summary>
<br>
<code>npm run dev -- -p 8080</code>
</details>

## For tinkerers

Next.js, Prisma and SQLite, in one folder. A runner on the server drives each chat, and pages only watch.

- [`CLAUDE.md`](CLAUDE.md) explains how every part works, and what not to break
- [`HANDOFF.md`](HANDOFF.md) has the current state, and what hasn't been tried for real
- Another vendor that speaks OpenAI's API is one line in [`directory.ts`](lib/providers/directory.ts)

```bash
npm run build && npm run lint
```

<details>
<summary><strong>Use it from a script</strong></summary>

| | |
|---|---|
| `POST /api/conversations/[id]/run` | Start, pause, stop, one turn, verdict: `{action, apiKeys, apiUrls}` |
| `GET /api/conversations/[id]/live` | Everything that happens in a chat, as it happens (server-sent events) |
| `POST /api/chat` | One turn, streamed |
| `GET /api/conversations/[id]/export?format=jsonl` | Also `csv`, `markdown`, `json` |
| `POST /api/runs/stop` | Stop everything |

</details>

## Credits

Set in [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), with emoji by [Noto](https://github.com/googlefonts/noto-emoji). Every picture here is the app itself, in chats that really happened. The lines in the banner are from the same one, shortened.

MIT licensed.

<div align="center"><br><sub>"I'd check the stove and the smoke alarms before debating which machine has the better manners." Vesper, on GPT</sub></div>
