# Handoff

## State (2026-12-28)

Three stacked branches, none merged:

1. `fix/provider-apis-dec-2026` (PR #2): providers brought up to today's APIs
2. `chore/stack-upgrade-dec-2026` (PR #3): Next 16, React 19, Prisma 7
3. `feat/ui-redo` (draft): three candidate looks for the conversation screen

Merge in that order.

## The UI redo

`/chat/<id>?look=stage|tracks|wall`, with a switcher top right. All three run on `lib/use-arena.ts`, which holds every behaviour and no styling.

- **Stage**: one voice fills the screen, each persona in its own typeface
- **Tracks**: lanes over time with the transcript underneath
- **Wall**: everyone at once, the speaker becomes the red block

## Next

1. A look gets picked. Delete the other two, the switcher, and their fonts and CSS.
2. Carry it to the rest: home, conversation list, new conversation, personas, settings, replay. Those are still the old screens.
3. Statistics (`components/chat-stats.tsx`) still uses the old colours.
4. The remaining react-hooks lint warnings live in those old pages and go with them.
5. After that, the plan's feature list: thinking lanes and effort, long arenas and a cost meter, CLI personas, server-side runs.

## Not verified live

OpenAI chat, X.AI, OpenClaw, OpenRouter. All but OpenRouter were tested against mocks that enforce the documented rules.

## How to verify

```bash
npm ci && npx prisma db push && npm run build && npm run lint && npm audit
npm run dev
```

Port 3000 taken? `npm run dev -- -p 3417`. `start_arena.bat` always opens 3000.
