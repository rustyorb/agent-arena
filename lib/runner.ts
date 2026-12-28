// Drives chats on the server, so they carry on with no page open. One loop per
// chat; pages subscribe and send commands.
import { resolveConductor } from "@/lib/conductor";
import { prisma } from "@/lib/db";
import type { Run } from "@/lib/generated/prisma/client";
import { runJudge } from "@/lib/judge";
import { measure } from "@/lib/measure";
import { rewind } from "@/lib/messages";
import { OUTSIDERS } from "@/lib/outsiders";
import { DIRECTORY, providerName } from "@/lib/providers/directory";
import { passing } from "@/lib/providers/http";
import { advance, type LiveTurn, type RunCommand, type RunEvent, type RunState, type RunStatus } from "@/lib/run-state";
import { runTurn, TurnRefused } from "@/lib/turn";

type Keys = Record<string, string>;
// A key stays with the address it came with. Otherwise anyone who can reach
// the API could have a remembered key sent to a server of theirs.
type Access = Record<string, { key: string; url: string }>;

const place = (id: string, url?: string) =>
  (url?.trim() || DIRECTORY.find((p) => p.id === id)?.url || "").replace(/\/+$/, "");

const accessFrom = (keys: Keys = {}, urls: Keys = {}): Access =>
  Object.fromEntries(Object.entries(keys).filter(([, key]) => key).map(([id, key]) => [id, { key, url: place(id, urls[id]) }]));

const keysFor = (access: Access, urls: Keys): Keys =>
  Object.fromEntries(Object.entries(access).filter(([id, a]) => a.url === place(id, urls[id])).map(([id, a]) => [id, a.key]));

interface Driver {
  busy: boolean;
  access: Access; // in memory only, never written down
  inTurn: boolean; // from before the first word until the turn is saved
  live: LiveTurn | null;
  judging: boolean;
  loop?: Promise<void>; // settles when the current drive is over
  abort?: AbortController;
  wake?: () => void; // cuts the pause between turns short
  pace?: (seconds: number) => void; // changes how long that pause is while it lasts
  nextAt?: number;
  nudges: number; // so a wake-up just before the pause isn't missed
  listeners: Set<(event: RunEvent) => void>;
}

// On globalThis because Next bundles each route separately, and they must all
// see the same drivers
const store = globalThis as unknown as { arenaDrivers?: Map<string, Driver>; arenaWatch?: NodeJS.Timeout };
const drivers = (store.arenaDrivers ??= new Map());

function driver(id: string): Driver {
  let d = drivers.get(id);
  if (!d) drivers.set(id, (d = { busy: false, access: {}, inTurn: false, live: null, judging: false, nudges: 0, listeners: new Set() }));
  return d;
}

export const isBusy = (id: string) => drivers.get(id)?.busy ?? false;

export const busyChats = () => [...drivers].filter(([, d]) => d.busy).map(([id, d]) => ({ id, judging: d.judging }));

// Hangs up on whoever is talking or judging, whatever the database says
export function cutOff(id: string) {
  const d = driver(id);
  d.abort?.abort();
  nudge(d);
}

// For a turn or verdict taken outside the loop. Undefined when the chat is
// busy. Always release it, or the chat stays locked.
export function claim(id: string): AbortController | undefined {
  const d = driver(id);
  if (d.busy) return;
  d.busy = true;
  return (d.abort = new AbortController());
}

export function release(id: string) {
  const d = driver(id);
  d.busy = false;
  d.abort = undefined;
  drive(id); // Start may have been pressed meanwhile. Ends at once if not.
}

function nudge(d: Driver) {
  d.nudges++;
  d.wake?.();
}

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
    broadcast: r.broadcast ? JSON.parse(r.broadcast) : null,
    nextSpeakerId: r.nextSpeakerId,
    live: d.live,
    nextAt: d.nextAt ? new Date(d.nextAt).toISOString() : null,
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
export function chatChanged(id: string) {
  emit(id, { type: "changed" });
  keepMeasuring(id);
}

// A persona can be in any number of chats
export const personaChanged = () => drivers.forEach((_, id) => chatChanged(id));

// For the Dynamics page. Never awaited: a chat doesn't wait for its measurements
function keepMeasuring(id: string, afresh = false) {
  const read = async () => {
    const on = await prisma.conversation.count({ where: { id, OR: [{ labelModel: { not: null } }, { embedModel: { not: null } }] } });
    if (!on) {
      if (afresh) emit(id, { type: "measured" }); // it was just switched off
      return;
    }
    await measure(id, async () => {
      const run = await row(id);
      const apiUrls = JSON.parse(run.apiUrls);
      const access = { ...accessFrom(environmentKeys()), ...driver(id).access };
      return { apiKeys: keysFor(access, apiUrls), apiUrls, conductor: JSON.parse(run.conductor) };
    }, () => emit(id, { type: "measured" }), afresh);
  };
  read().catch((error) => console.error(`Measuring ${id}:`, error));
}

export async function command(
  id: string,
  cmd: RunCommand,
  from: { apiKeys?: Keys; apiUrls?: Record<string, string>; conductor?: unknown } = {}
) {
  const run = await row(id);
  const d = driver(id);
  if (d.busy && cmd.action === "turn") throw new TurnRefused("Someone is already talking in this chat", 409);
  if (d.busy && cmd.action === "verdict") throw new TurnRefused("Wait until nobody is talking, or pause them", 409);
  // Added to what's there: a phone without the keys may press Resume too
  Object.assign(d.access, accessFrom(from.apiKeys, from.apiUrls));
  const settings = {
    ...(from.apiKeys && { keyed: JSON.stringify(Object.keys(d.access)) }),
    ...(from.apiUrls && { apiUrls: JSON.stringify(from.apiUrls) }),
    ...(from.conductor ? { conductor: JSON.stringify(from.conductor) } : {}),
  };

  switch (cmd.action) {
    case "start": {
      const keep = run.status !== "idle";
      const daily = cmd.daily ?? (keep && run.daily);
      const startAt = cmd.startAt ? new Date(cmd.startAt) : cmd.startAt === undefined && daily ? run.startAt : null;
      // A kept time is for the daily repeat. Pressing Start means now.
      const later = Boolean(cmd.startAt) && startAt!.getTime() > Date.now();
      const asked = cmd.turns ? Math.max(1, Math.floor(cmd.turns)) : null;
      const turns = cmd.turns !== undefined || !keep
        ? { turnsLeft: asked, turnsPerRun: asked }
        : { turnsLeft: run.turnsLeft, turnsPerRun: run.turnsPerRun };
      await update(id, {
        ...settings,
        status: later ? "scheduled" : "running",
        note: null, startAt, daily, returnTo: null,
        delay: clampDelay(cmd.delay ?? run.delay), ...turns,
      });
      if (!later) drive(id);
      break;
    }
    case "turn":
      await update(id, { ...settings, status: "running", note: null, ...onlyOne(run) });
      drive(id);
      break;
    case "pause":
      // The speaker gets to finish. If nobody is speaking there's nothing to wait for.
      await update(id, { status: d.inTurn || d.judging ? "pausing" : "paused", note: null });
      nudge(d);
      break;
    case "stop":
      // Before and after: a loop about to write its own status sees the first,
      // and a turn that started just before the write gets the second
      cutOff(id);
      await update(id, { status: "idle", note: null, startAt: null, daily: false, turnsLeft: null, returnTo: null });
      cutOff(id);
      break;
    case "redo": {
      const goingOn = run.status === "running";
      await update(id, { status: "idle" });
      d.abort?.abort();
      nudge(d);
      await d.loop;
      const from = await rewind(id, cmd.messageId);
      if (!from) throw new TurnRefused("That message is gone already", 404);
      emit(id, { type: "changed" });
      await update(id, {
        ...settings,
        status: "running", note: null, nextSpeakerId: from.personaId,
        ...(goingOn ? {} : onlyOne(run)),
      });
      drive(id);
      break;
    }
    case "set": {
      const note = cmd.broadcast?.trim();
      const chat = note ? await prisma.conversation.findUnique({ where: { id } }) : null;
      if (cmd.delay !== undefined) d.pace?.(clampDelay(cmd.delay));
      await update(id, {
        ...(cmd.delay !== undefined && { delay: clampDelay(cmd.delay) }),
        ...(cmd.whispers && { whispers: JSON.stringify(cmd.whispers) }),
        ...(cmd.broadcast !== undefined && { broadcast: chat ? JSON.stringify({ note, waiting: JSON.parse(chat.personas) }) : null }),
        ...(cmd.nextSpeakerId !== undefined && { nextSpeakerId: cmd.nextSpeakerId }),
        ...(settings.conductor && { conductor: settings.conductor }),
      });
      break;
    }
    case "measure": {
      const { labelModel, embedModel, proposition } = cmd;
      await update(id, settings);
      await prisma.conversation.update({ where: { id }, data: { labelModel, embedModel, proposition: proposition && proposition.trim() } });
      keepMeasuring(id, true);
      break;
    }
    case "verdict":
      claim(id);
      try {
        await update(id, settings);
        await judge(id, true, d.abort!.signal);
      } finally {
        release(id);
      }
      break;
  }
  return stateOf(id);
}

// One turn, and then back to how things were
function onlyOne(run: Run): Partial<Run> {
  const returnTo = run.status === "scheduled" ? "scheduled" : run.status === "idle" ? "idle" : "paused";
  return { returnTo, ...(returnTo === "idle" && { turnsLeft: null, turnsPerRun: null, startAt: null, daily: false }) };
}

const clampDelay = (n: number) => Math.min(3600, Math.max(0, Number(n) || 0));

// `seen` is d.nudges from before the decision to wait
const sleep = (d: Driver, seconds: number, seen: number) =>
  new Promise<void>((resolve) => {
    if (d.nudges !== seen) return resolve();
    const timer = setTimeout(done, seconds * 1000);
    function done() {
      clearTimeout(timer);
      d.wake = undefined;
      resolve();
    }
    d.wake = done;
  });

// The pause between turns. Changing the delay counts right away, from when the
// last one stopped talking.
async function breather(id: string, d: Driver, seconds: number, seen: number) {
  if (d.nudges !== seen) return;
  const began = Date.now();
  let timer: NodeJS.Timeout;
  const over = new Promise<void>((resolve) => {
    d.wake = resolve;
    d.pace = (s) => {
      clearTimeout(timer);
      d.nextAt = began + s * 1000;
      timer = setTimeout(resolve, Math.max(0, d.nextAt - Date.now()));
    };
    d.pace(seconds);
  });
  emit(id, { type: "state", data: await stateOf(id) });
  await over;
  clearTimeout(timer!);
  d.wake = d.pace = d.nextAt = undefined;
}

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
      const { nudges } = d;
      // Before the status is read, so a Stop that comes after it always lands
      const { signal } = (d.abort = new AbortController());
      const run = await prisma.run.findUnique({ where: { conversationId: id } });
      if (!run) return; // the chat was deleted
      if (run.status === "pausing") await update(id, { status: "paused", returnTo: null });
      if (run.status !== "running") return;
      await prisma.run.update({ where: { conversationId: id }, data: { heartbeat: new Date() } });

      try {
        await turn(id, run, signal);
        failures = 0;
      } catch (error) {
        const message = (error as Error).message || "The turn failed";
        if (signal.aborted) continue; // stopped: the status says so already
        if (error instanceof TurnRefused) {
          // Out of budget, or a chat that can't run. Trying again won't help.
          await update(id, { status: "idle", note: message, startAt: null, daily: false, returnTo: null });
          emit(id, { type: "error", data: message });
          return;
        }
        console.error(`Chat ${id}:`, message);
        const seen = d.nudges;
        const now = await prisma.run.findUnique({ where: { conversationId: id } });
        if (signal.aborted || now?.status !== "running") continue; // stopped or paused meanwhile
        if (!now.returnTo && passing(message) && failures < RETRY_AFTER.length) {
          const wait = RETRY_AFTER[failures++];
          await update(id, { note: `${message.slice(0, 200)} Trying again in ${wait} seconds.` });
          await sleep(d, wait, seen);
          await update(id, { note: null });
          continue;
        }
        await update(id, {
          note: message.slice(0, 400), returnTo: null,
          // A bad night shouldn't be the end of a daily chat
          ...(!now.returnTo && now.daily && now.startAt
            ? { status: "scheduled", startAt: tomorrow(now.startAt), turnsLeft: now.turnsPerRun }
            : { status: now.returnTo ?? "paused" }),
        });
        emit(id, { type: "error", data: message });
        return;
      }

      if (signal.aborted) continue; // stopped while the judge was at it
      const after = await prisma.run.findUnique({ where: { conversationId: id } });
      if (!after) return;
      const left = after.turnsLeft === null ? null : after.turnsLeft - 1;
      const cap = resolveConductor(JSON.parse(after.conductor)).messageCap;
      const capped = cap > 0 && (await turnsTaken(id)) >= cap;
      if (signal.aborted) continue; // or one of the writes below would undo the Stop
      if (after.returnTo === "scheduled") {
        await update(id, { status: "scheduled", returnTo: null });
        return;
      }
      if (left === 0 || (capped && after.status === "running")) {
        await update(id, {
          turnsLeft: after.daily ? after.turnsPerRun : null, returnTo: null,
          note: capped && left !== 0 ? `Reached the ${cap}-turn cap. Raise it in Settings.` : null,
          ...(after.daily && after.startAt
            ? { status: "scheduled", startAt: tomorrow(after.startAt) }
            : { status: "idle", startAt: null }),
        });
        return;
      }
      if (after.returnTo) {
        await update(id, { status: after.returnTo, returnTo: null, turnsLeft: left });
        return;
      }
      if (left !== null) await update(id, { turnsLeft: left });
      if (after.status === "running") await breather(id, d, after.delay, nudges);
    }
  } catch (error) {
    console.error(`Chat ${id} stopped:`, error);
  } finally {
    clearInterval(beat);
    d.busy = false;
    d.live = null;
    d.abort = undefined;
    // Pages heard about a Stop while the speaker was still there
    const run = await prisma.run.findUnique({ where: { conversationId: id } }).catch(() => null);
    if (run) emit(id, { type: "state", data: await stateOf(id, run) });
  }
}

function tomorrow(at: Date) {
  const next = new Date(at);
  while (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return next;
}

const turnsTaken = (id: string) =>
  prisma.message.count({ where: { conversationId: id, isJudge: false, outputTokens: { not: null }, originId: null } });

async function turn(id: string, run: Run, signal: AbortSignal) {
  const d = driver(id);
  const apiUrls = JSON.parse(run.apiUrls);
  d.inTurn = true;
  try {
    const events = runTurn({
      conversationId: id,
      apiKeys: keysFor(d.access, apiUrls),
      apiUrls,
      conductor: JSON.parse(run.conductor),
      whispers: JSON.parse(run.whispers),
      broadcast: run.broadcast ? JSON.parse(run.broadcast) : null,
      nextSpeakerId: run.nextSpeakerId,
      signal,
    });
    for await (const event of events) {
      if (event.type === "persona") {
        d.live = { personaId: event.data.id, content: "", thinking: "", lookups: [], startedAt: new Date().toISOString() };
        emit(id, { type: "state", data: await stateOf(id) });
      } else if (event.type !== "done") {
        d.live = advance(d.live!, event);
        emit(id, event);
      } else {
        const { personaId, content, message } = event.data;
        d.live = null;
        emit(id, { type: "spoke", data: { personaId, content, message } });
        chatChanged(id);
        // Used up now that the turn is safely saved. Anything newer was
        // written while they were talking, and is for next time.
        const { whispers, broadcast, nextSpeakerId } = await row(id);
        const rest = JSON.parse(whispers);
        if (rest[personaId] === JSON.parse(run.whispers)[personaId]) delete rest[personaId];
        const waiting = broadcast ? JSON.parse(broadcast).waiting.filter((p: string) => p !== personaId) : [];
        await update(id, {
          whispers: JSON.stringify(rest),
          ...(broadcast === run.broadcast && { broadcast: waiting.length ? JSON.stringify({ ...JSON.parse(broadcast!), waiting }) : null }),
          ...(nextSpeakerId === personaId && run.nextSpeakerId === personaId && { nextSpeakerId: null }),
        });
      }
    }
  } finally {
    d.live = null;
    d.inTurn = false;
  }
  await judge(id, false, signal);
}

// A round is due each time everybody has had another turn
async function judge(id: string, final: boolean, signal: AbortSignal) {
  const chat = await prisma.conversation.findUnique({
    where: { id },
    include: { messages: { where: { isJudge: false, personaId: { notIn: OUTSIDERS } }, select: { id: true } } },
  });
  if (!chat?.judgeId) return;
  const judged = chat.scores ? JSON.parse(chat.scores).lastJudgedCount : 0;
  if (!final && chat.messages.length - judged < JSON.parse(chat.personas).length) return;

  const d = driver(id);
  const run = await row(id);
  const apiUrls = JSON.parse(run.apiUrls);
  d.judging = true;
  emit(id, { type: "state", data: await stateOf(id) });
  try {
    await runJudge({ conversationId: id, apiKeys: keysFor(d.access, apiUrls), apiUrls, final, conductor: JSON.parse(run.conductor), signal });
    emit(id, { type: "changed" });
  } catch (error) {
    // A judge that can't make sense isn't worth stopping the chat for
    if (!signal.aborted) emit(id, { type: "error", data: `The judge gave no verdict: ${(error as Error).message}` });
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

async function missingKeys({ conversationId: id, keyed }: Run, keys: Keys): Promise<string[]> {
  const chat = await prisma.conversation.findUnique({ where: { id } });
  if (!chat) return [];
  const members = await prisma.persona.findMany({
    where: { id: { in: [...JSON.parse(chat.personas), ...(chat.judgeId ? [chat.judgeId] : [])] } },
  });
  // Custom providers may or may not need one: they do if they had one before
  const need = new Set([...DIRECTORY.filter((p) => p.key === "required").map((p) => p.id), ...JSON.parse(keyed)]);
  return [...new Set(members.map((m) => m.provider))].filter((p) => need.has(p) && !keys[p]).map(providerName);
}

async function pickUp(run: Run) {
  const id = run.conversationId;
  const d = driver(id);
  if (d.busy) return;
  d.access = { ...accessFrom(environmentKeys()), ...d.access };
  // Only while it's still as it was found: a Stop may come in meanwhile
  const become = async (status: RunStatus, note: string | null) => {
    const { count } = await prisma.run.updateMany({ where: { conversationId: id, status: run.status }, data: { status, note } });
    if (count) emit(id, { type: "state", data: await stateOf(id) });
    return count > 0;
  };
  const missing = await missingKeys(run, keysFor(d.access, JSON.parse(run.apiUrls)));
  if (missing.length) {
    if (run.status !== "waiting") {
      await become("waiting", `Needs your ${missing.join(" and ")} key. Open the app in the browser that has it, and it carries on.`);
    }
    return;
  }
  if (await become("running", null)) drive(id);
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
export async function offerKeys(keys: Keys, urls: Keys = {}) {
  for (const run of await prisma.run.findMany({ where: { status: "waiting" } })) {
    Object.assign(driver(run.conversationId).access, accessFrom(keys, urls));
    const apiUrls = JSON.stringify({ ...JSON.parse(run.apiUrls), ...urls });
    await update(run.conversationId, { apiUrls });
    await pickUp({ ...run, apiUrls }); // as it was found, or a Stop since then goes unnoticed
  }
}

export const activeRuns = () =>
  prisma.run.findMany({ where: { status: { not: "idle" } }, select: { conversationId: true, status: true } });
