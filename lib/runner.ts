// Drives chats on the server, so they carry on with no page open. One loop per
// chat; pages subscribe and send commands.
import { resolveConductor } from "@/lib/conductor";
import { prisma } from "@/lib/db";
import type { Run } from "@/lib/generated/prisma/client";
import { runJudge } from "@/lib/judge";
import { rewind } from "@/lib/messages";
import { OUTSIDERS } from "@/lib/outsiders";
import { DIRECTORY } from "@/lib/providers/directory";
import type { LiveTurn, RunCommand, RunEvent, RunState, RunStatus } from "@/lib/run-state";
import { runTurn, TurnRefused } from "@/lib/turn";

type Keys = Record<string, string>;

interface Driver {
  busy: boolean;
  keys?: Keys; // in memory only, never written down
  live: LiveTurn | null;
  judging: boolean;
  loop?: Promise<void>; // settles when the current drive is over
  abort?: AbortController;
  wake?: () => void; // cuts the pause between turns short
  listeners: Set<(event: RunEvent) => void>;
}

// On globalThis because Next bundles each route separately, and they must all
// see the same drivers
const store = globalThis as unknown as { arenaDrivers?: Map<string, Driver>; arenaWatch?: NodeJS.Timeout };
const drivers = (store.arenaDrivers ??= new Map());

function driver(id: string): Driver {
  let d = drivers.get(id);
  if (!d) drivers.set(id, (d = { busy: false, live: null, judging: false, listeners: new Set() }));
  return d;
}

export const isBusy = (id: string) => drivers.get(id)?.busy ?? false;

const row = (id: string) =>
  prisma.run.upsert({ where: { conversationId: id }, create: { conversationId: id }, update: {} });

export async function stateOf(id: string, run?: Run): Promise<RunState> {
  const r = run ?? (await row(id));
  const d = driver(id);
  return {
    status: r.status as RunStatus,
    note: r.note,
    delay: r.delay,
    turnsLeft: r.turnsLeft,
    startAt: r.startAt?.toISOString() ?? null,
    daily: r.daily,
    whispers: JSON.parse(r.whispers),
    nextSpeakerId: r.nextSpeakerId,
    live: d.live,
    judging: d.judging,
  };
}

const emit = (id: string, event: RunEvent) => driver(id).listeners.forEach((listen) => listen(event));

async function update(id: string, data: Partial<Omit<Run, "conversationId">>) {
  const run = await prisma.run.update({ where: { conversationId: id }, data });
  emit(id, { type: "state", data: await stateOf(id, run) });
  return run;
}

export function subscribe(id: string, listen: (event: RunEvent) => void) {
  driver(id).listeners.add(listen);
  return () => driver(id).listeners.delete(listen);
}

// For changes made elsewhere: an edited message, a new member
export const chatChanged = (id: string) => emit(id, { type: "changed" });

// A persona can be in any number of chats
export const personaChanged = () => drivers.forEach((_, id) => chatChanged(id));

export async function command(
  id: string,
  cmd: RunCommand,
  from: { apiKeys?: Keys; apiUrls?: Record<string, string>; conductor?: unknown } = {}
) {
  const run = await row(id);
  const d = driver(id);
  if (from.apiKeys) d.keys = from.apiKeys;
  const settings = {
    ...(from.apiUrls && { apiUrls: JSON.stringify(from.apiUrls) }),
    ...(from.conductor ? { conductor: JSON.stringify(from.conductor) } : {}),
  };

  switch (cmd.action) {
    case "start": {
      const startAt = cmd.startAt ? new Date(cmd.startAt) : null;
      const later = startAt !== null && startAt.getTime() > Date.now();
      const turns = cmd.turns ? Math.max(1, Math.floor(cmd.turns)) : null;
      await update(id, {
        ...settings,
        status: later ? "scheduled" : "running",
        note: null, startAt, daily: cmd.daily ?? false,
        delay: clampDelay(cmd.delay ?? run.delay), turnsLeft: turns, turnsPerRun: turns,
      });
      if (!later) drive(id);
      break;
    }
    case "turn":
      if (d.busy) throw new TurnRefused("Someone is already talking in this chat", 409);
      await update(id, { ...settings, status: "running", note: null, turnsLeft: 1, turnsPerRun: null, startAt: null, daily: false });
      drive(id);
      break;
    case "pause":
      // The speaker gets to finish. If nobody is speaking there's nothing to wait for.
      await update(id, { status: d.live || d.judging ? "pausing" : "paused", note: null });
      d.wake?.();
      break;
    case "stop":
      await update(id, { status: "idle", note: null, startAt: null, daily: false, turnsLeft: null });
      d.abort?.abort();
      d.wake?.();
      break;
    case "redo": {
      const goingOn = run.status === "running";
      await update(id, { status: "idle" });
      d.abort?.abort();
      d.wake?.();
      await d.loop;
      const from = await rewind(id, cmd.messageId);
      if (!from) throw new TurnRefused("That message is gone already", 404);
      emit(id, { type: "changed" });
      await update(id, {
        ...settings,
        status: "running", note: null, nextSpeakerId: from.personaId,
        ...(goingOn ? {} : { turnsLeft: 1, turnsPerRun: null, startAt: null, daily: false }),
      });
      drive(id);
      break;
    }
    case "set":
      await update(id, {
        ...(cmd.delay !== undefined && { delay: clampDelay(cmd.delay) }),
        ...(cmd.whispers && { whispers: JSON.stringify(cmd.whispers) }),
        ...(cmd.nextSpeakerId !== undefined && { nextSpeakerId: cmd.nextSpeakerId }),
      });
      break;
    case "verdict":
      if (d.busy) throw new TurnRefused("Wait until nobody is talking, or pause them", 409);
      await update(id, settings);
      d.busy = true;
      await judge(id, true).finally(() => (d.busy = false));
      break;
  }
  return stateOf(id);
}

const clampDelay = (n: number) => Math.min(3600, Math.max(0, Number(n) || 0));

const sleep = (d: Driver, seconds: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, seconds * 1000);
    function done() {
      clearTimeout(timer);
      d.wake = undefined;
      resolve();
    }
    d.wake = done;
  });

// Worth another go by itself: the vendor is busy, or the network blinked
const passing = (message: string) => /\b(429|5\d\d)\b|overloaded|rate.?limit|fetch failed|timed? ?out|ECONN|terminated/i.test(message);
const RETRY_AFTER = [5, 20, 60];

function drive(id: string) {
  const d = driver(id);
  if (d.busy) return;
  d.busy = true;
  d.loop = keepTalking(id, d);
}

async function keepTalking(id: string, d: Driver) {
  const beat = setInterval(() => {
    prisma.run.update({ where: { conversationId: id }, data: { heartbeat: new Date() } }).catch(() => {});
  }, 10_000);
  let failures = 0;

  try {
    while (true) {
      const run = await prisma.run.findUnique({ where: { conversationId: id } });
      if (!run) return; // the chat was deleted
      if (run.status === "pausing") await update(id, { status: "paused" });
      if (run.status !== "running") return;
      await prisma.run.update({ where: { conversationId: id }, data: { heartbeat: new Date() } });

      try {
        await turn(id, run);
        failures = 0;
      } catch (error) {
        const message = (error as Error).message || "The turn failed";
        if (d.abort?.signal.aborted) continue; // stopped: the status says so already
        if (error instanceof TurnRefused) {
          // Out of budget, or a chat that can't run. Trying again won't help.
          await update(id, { status: "idle", note: message, startAt: null, daily: false });
          emit(id, { type: "error", data: message });
          return;
        }
        console.error(`Chat ${id}:`, message);
        if (run.turnsLeft !== 1 && passing(message) && failures < RETRY_AFTER.length) {
          const wait = RETRY_AFTER[failures++];
          await update(id, { note: `${message.slice(0, 200)} Trying again in ${wait} seconds.` });
          await sleep(d, wait);
          await update(id, { note: null });
          continue;
        }
        await update(id, { status: run.turnsLeft === 1 ? "idle" : "paused", note: message.slice(0, 400) });
        emit(id, { type: "error", data: message });
        return;
      }

      const after = await prisma.run.findUnique({ where: { conversationId: id } });
      if (!after) return;
      const left = after.turnsLeft === null ? null : after.turnsLeft - 1;
      const cap = resolveConductor(JSON.parse(after.conductor)).messageCap;
      const capped = cap > 0 && (await turnsTaken(id)) >= cap;
      if (left === 0 || (capped && after.status === "running")) {
        await update(id, {
          turnsLeft: after.daily ? after.turnsPerRun : null,
          note: capped && left !== 0 ? `Reached the ${cap}-turn cap. Raise it in Settings.` : null,
          ...(after.daily && after.startAt
            ? { status: "scheduled", startAt: tomorrow(after.startAt) }
            : { status: "idle", startAt: null }),
        });
        return;
      }
      if (left !== null) await update(id, { turnsLeft: left });
      if (after.status === "running") await sleep(d, after.delay);
    }
  } catch (error) {
    console.error(`Chat ${id} stopped:`, error);
  } finally {
    clearInterval(beat);
    d.busy = false;
    d.live = null;
    d.abort = undefined;
  }
}

function tomorrow(at: Date) {
  const next = new Date(at);
  while (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return next;
}

const turnsTaken = (id: string) =>
  prisma.message.count({ where: { conversationId: id, isJudge: false, outputTokens: { not: null } } });

async function turn(id: string, run: Run) {
  const d = driver(id);
  d.abort = new AbortController();
  try {
    const events = runTurn({
      conversationId: id,
      apiKeys: d.keys,
      apiUrls: JSON.parse(run.apiUrls),
      conductor: JSON.parse(run.conductor),
      whispers: JSON.parse(run.whispers),
      nextSpeakerId: run.nextSpeakerId,
      signal: d.abort.signal,
    });
    for await (const event of events) {
      if (event.type === "persona") {
        d.live = { personaId: event.data.id, content: "", thinking: "", startedAt: new Date().toISOString() };
        emit(id, { type: "state", data: await stateOf(id) });
      } else if (event.type === "thinking" || event.type === "content") {
        d.live![event.type] += event.data;
        emit(id, event);
      } else {
        const { personaId, content } = event.data;
        d.live = null;
        // Used up now that the turn is safely saved
        const { whispers, nextSpeakerId } = await row(id);
        const rest = JSON.parse(whispers);
        delete rest[personaId];
        emit(id, { type: "changed" });
        emit(id, { type: "spoke", data: { personaId, content } });
        await update(id, {
          whispers: JSON.stringify(rest),
          ...(nextSpeakerId === personaId && { nextSpeakerId: null }),
        });
      }
    }
  } finally {
    d.live = null;
  }
  await judge(id, false);
}

// A round is due each time everybody has had another turn
async function judge(id: string, final: boolean) {
  const chat = await prisma.conversation.findUnique({
    where: { id },
    include: { messages: { where: { isJudge: false, personaId: { notIn: OUTSIDERS } }, select: { id: true } } },
  });
  if (!chat?.judgeId) return;
  const judged = chat.scores ? JSON.parse(chat.scores).lastJudgedCount : 0;
  if (!final && chat.messages.length - judged < JSON.parse(chat.personas).length) return;

  const d = driver(id);
  const run = await row(id);
  d.judging = true;
  emit(id, { type: "state", data: await stateOf(id) });
  try {
    await runJudge({ conversationId: id, apiKeys: d.keys, apiUrls: JSON.parse(run.apiUrls), final, signal: d.abort?.signal });
    emit(id, { type: "changed" });
  } catch (error) {
    // A judge that can't make sense isn't worth stopping the chat for
    if (!d.abort?.signal.aborted) emit(id, { type: "error", data: `The judge gave no verdict: ${(error as Error).message}` });
  } finally {
    d.judging = false;
    emit(id, { type: "state", data: await stateOf(id) });
  }
}

// ---------- after a restart, and on schedule ----------

// Keys for a run nobody is around to supply them for: <PROVIDER>_API_KEY from
// the environment
const environmentKeys = (): Keys =>
  Object.fromEntries(
    DIRECTORY.filter((p) => p.key !== "none").flatMap((p) => {
      const key = process.env[`${p.id.toUpperCase()}_API_KEY`];
      return key ? [[p.id, key]] : [];
    })
  );

async function missingKeys(id: string, keys: Keys): Promise<string[]> {
  const chat = await prisma.conversation.findUnique({ where: { id } });
  if (!chat) return [];
  const members = await prisma.persona.findMany({
    where: { id: { in: [...JSON.parse(chat.personas), ...(chat.judgeId ? [chat.judgeId] : [])] } },
  });
  return DIRECTORY.filter((p) => p.key === "required" && members.some((m) => m.provider === p.id) && !keys[p.id]).map((p) => p.name);
}

async function pickUp(run: Run) {
  const id = run.conversationId;
  const d = driver(id);
  if (d.busy) return;
  d.keys = { ...environmentKeys(), ...d.keys };
  const missing = await missingKeys(id, d.keys);
  if (missing.length) {
    if (run.status !== "waiting") {
      await update(id, { status: "waiting", note: `Needs your ${missing.join(" and ")} key. Open the app in the browser that has it, and it carries on.` });
    }
    return;
  }
  await update(id, { status: "running", note: null });
  drive(id);
}

// Looks for chats that should be going and aren't: due ones, and ones whose
// server went away. The heartbeat keeps two servers on one database from both
// driving the same chat.
async function lookAround() {
  const silent = new Date(Date.now() - 35_000);
  const runs = await prisma.run.findMany({
    where: {
      OR: [
        { status: "scheduled", startAt: { lte: new Date() } },
        { status: "waiting" },
        { status: { in: ["running", "pausing"] }, OR: [{ heartbeat: null }, { heartbeat: { lt: silent } }] },
      ],
    },
  });
  for (const run of runs) {
    if (isBusy(run.conversationId)) continue;
    if (run.status === "pausing") await update(run.conversationId, { status: "paused" });
    else await pickUp(run);
  }
}

export function startWatching() {
  store.arenaWatch ??= setInterval(() => lookAround().catch((error) => console.error("Runs:", error)), 10_000);
}

// A page has opened with these keys: see if anyone was waiting for them
export async function offerKeys(keys: Keys) {
  for (const run of await prisma.run.findMany({ where: { status: "waiting" } })) {
    driver(run.conversationId).keys = keys;
    await pickUp(run);
  }
}
