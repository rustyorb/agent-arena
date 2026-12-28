# Handoff

## State (2026-12-28)

Three stacked branches, none merged:

1. `fix/provider-apis-dec-2026` (PR #2): providers brought up to today's APIs
2. `chore/stack-upgrade-dec-2026` (PR #3): Next 16, React 19, Prisma 7
3. `feat/ui-redo` (PR #4): the app is a group chat now, every page in a messenger layout

Merge in that order.

## The UI

Three earlier looks (Stage, Tracks, Wall) were tried and dropped for a traditional group chat. They are in commit `bba20ad` if ever wanted. CLAUDE.md, "UI", says how the new one is put together.

## Next

1. The remaining react-hooks lint warnings are in the settings, personas and new-chat pages, whose markup changed but whose data loading didn't.
2. After that, the plan's feature list: thinking lanes and effort, long arenas and a cost meter, CLI personas, server-side runs.

## Not verified live

OpenAI chat, X.AI, OpenClaw, OpenRouter. All but OpenRouter were tested against mocks that enforce the documented rules.

## How to verify

```bash
npm ci && npx prisma db push && npm run build && npm run lint && npm audit
npm run dev
```

Port 3000 taken? `npm run dev -- -p 3417`. `start_arena.bat` always opens 3000.
