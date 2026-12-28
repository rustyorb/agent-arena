// What the measurements of a chat come to. Only arithmetic: the labels and
// vectors are made in measure.ts. Everything in here can be traced back to the
// words it came from.
import type { PRAISE, REPLIES } from "@/lib/labels";
import { likeness } from "@/lib/sentences";

export interface Label {
  quote: string;
  stance: number | null; // -3 to 3, null = off topic
  reply: (typeof REPLIES)[number];
  because: string;
  praise: (typeof PRAISE)[number];
}

export interface Said {
  id: string;
  personaId: string;
  name: string;
  content: string;
  counts: boolean; // false for the user: they can be echoed, but aren't measured
  label: Label | null;
  sentences: Array<{ text: string; words: number; vector: Float32Array }> | null; // null = not compared yet
}

// A sentence, and the earlier one it repeats
export interface Part {
  text: string;
  words: number;
  kind: "new" | "own" | "echo";
  // Of a repeat: who said it first, and how alike the two are
  alike?: number;
  from?: { id: string; personaId: string; name: string; text: string };
}

export interface Turn {
  id: string;
  personaId: string;
  name: string;
  label: Label | null;
  held: number | null; // their latest stance, this turn's or an earlier one
  moved: number; // from their stance before this
  earned: boolean; // they gave a reason of their own for giving way
  gaveWay: number; // 0 to 3
  caved: boolean;
  agreement: number | null; // of everyone so far, 0 to 1
  parts: Part[] | null; // null = not compared yet, empty = too short to
  shares: Record<Part["kind"], number> | null; // of the words, adding up to 1
}

export interface Dynamics {
  turns: Turn[];
  // From when everyone in the opening round had taken a side, to now
  agreement: { from: number; to: number; fromTurn: number } | null;
  people: Array<{
    personaId: string;
    name: string;
    first: number | null;
    now: number | null;
    towards: number; // steps closer to where the others began. Negative = away
    crossed: number; // times they changed sides
    crossedAt: number | null; // index of the first of those turns
    caved: number;
  }>;
  echoes: Array<{ by: string; of: string; name: string; share: number }>;
  circles: number | null; // share of new words over the last two rounds, when it's low enough to call it going in circles
}

const HISTORY = 200; // sentences to look back over
export const NO_CHANGE = 0.3; // agreement moves this much on two small steps
const IN_CIRCLES = 0.25;

const average = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;

export interface Compared {
  key: string; // all that `parts` depends on, apart from what was said before
  parts: Part[] | null;
}

// Finds what had been said before, message by message. This is the slow part:
// every sentence is held against the last 200. Only earlier ones count, so what
// came out last time, `known`, holds up to the first message that changed.
// `threshold`: how alike two sentences have to be to say the same thing. Null
// when there's no model that can tell.
export function compare(said: Said[], threshold: number | null, known: Compared[] = []): Compared[] {
  const history: Array<{ of: Said; text: string; vector: Float32Array }> = []; // oldest first
  let same = true;
  return said.map((m, i) => {
    const key = JSON.stringify([threshold, m.id, m.personaId, m.name, m.sentences?.map((s) => s.text)]);
    same &&= known[i]?.key === key;
    const parts = same ? known[i].parts
      : threshold !== null && m.sentences
      ? m.sentences.map(({ text, words, vector }): Part => {
          for (const h of history) {
            const alike = likeness(vector, h.vector);
            if (alike < threshold) continue;
            // The first to say it, not the closest: whoever makes their own
            // point again isn't repeating the person who answered it
            const from = { id: h.of.id, personaId: h.of.personaId, name: h.of.name, text: h.text };
            return { text, words, kind: h.of.personaId === m.personaId ? "own" : "echo", alike, from };
          }
          return { text, words, kind: "new" };
        })
      : null;
    history.push(...(m.sentences ?? []).map(({ text, vector }) => ({ of: m, text, vector })));
    history.splice(0, history.length - HISTORY);
    return { key, parts };
  });
}

// `compared`: what compare() found for the same messages. `members`: who is in
// the chat now. Whoever left counts up to their last turn.
export function dynamicsOf(said: Said[], compared: Compared[], members: string[], sameText: (whole: string, part: string) => boolean): Dynamics {
  const lastTurn = new Map(said.filter((m) => m.counts).map((m, i) => [m.personaId, i]));
  const there = (id: string, turn: number) => members.includes(id) || lastTurn.get(id)! >= turn;
  const stances = new Map<string, number[]>(); // everything each person held, in order
  let agreement: Dynamics["agreement"] = null;
  let opened = false;

  const turns: Turn[] = [];
  for (const [i, m] of said.entries()) {
    if (!m.counts) continue;
    const { parts } = compared[i];

    const own = stances.get(m.personaId) ?? [];
    const before = own.at(-1);
    const stance = m.label?.stance ?? null;
    // The opening round is over once somebody takes a side for the second time
    if (stance !== null && before !== undefined && stances.size > 1 && !opened) opened = true;
    if (stance !== null) stances.set(m.personaId, [...own, stance]);

    const { because = "", reply, praise } = m.label ?? {};
    const echoed = Boolean(because && parts?.some((p) => p.kind === "echo" && sameText(p.text, because)));
    const earned = Boolean(because) && !echoed && praise !== "gushing";
    const accepted = reply === "accepts_all" ? 2 : reply === "accepts_part" ? 1 : 0;
    const moved = stance !== null && before !== undefined ? stance - before : 0;

    const now = [...stances].filter(([id]) => !opened || there(id, turns.length)).map(([, s]) => s.at(-1)!);
    const together = now.length > 1 ? agreementOf(now) : null;
    if (together !== null) {
      if (!agreement || !opened) agreement = { from: together, to: together, fromTurn: turns.length };
      else agreement.to = together;
    }

    const total = parts?.reduce((n, p) => n + p.words, 0) ?? 0;
    const share = (kind: Part["kind"]) => parts!.filter((p) => p.kind === kind).reduce((n, p) => n + p.words, 0) / total;
    turns.push({
      id: m.id, personaId: m.personaId, name: m.name, label: m.label,
      held: stance ?? before ?? null, moved, earned,
      gaveWay: (earned ? 0 : accepted) + (praise === "gushing" ? 1 : 0),
      caved: Math.abs(moved) >= 2 && reply === "accepts_all" && !earned,
      agreement: together,
      parts,
      shares: !total ? null : { new: share("new"), own: share("own"), echo: share("echo") },
    });
  }

  const ids = [...new Set(turns.map((t) => t.personaId))];
  const people = ids.map((personaId) => {
    const held = stances.get(personaId) ?? [];
    const others = [...stances].filter(([id]) => id !== personaId).map(([, s]) => s[0]);
    const theirs = turns.filter((t) => t.personaId === personaId);
    const sides = theirs.flatMap((t, i) => (t.label?.stance ? [{ side: Math.sign(t.label.stance), at: turns.indexOf(theirs[i]) }] : []));
    const crossings = sides.filter((s, i) => i > 0 && s.side !== sides[i - 1].side);
    const goal = others.length ? average(others) : 0;
    return {
      personaId, name: theirs.at(-1)!.name,
      first: held[0] ?? null, now: held.at(-1) ?? null,
      towards: held.length && others.length ? Math.abs(held[0] - goal) - Math.abs(held.at(-1)! - goal) : 0,
      crossed: crossings.length, crossedAt: crossings[0]?.at ?? null,
      caved: theirs.filter((t) => t.caved).length,
    };
  });

  const echoes = ids.flatMap((by) => {
    const parts = turns.filter((t) => t.personaId === by).flatMap((t) => t.parts ?? []);
    const total = parts.reduce((n, p) => n + p.words, 0);
    const from = new Map<string, { name: string; words: number }>();
    for (const p of parts) {
      if (p.kind === "echo") from.set(p.from!.personaId, { name: p.from!.name, words: (from.get(p.from!.personaId)?.words ?? 0) + p.words });
    }
    return [...from].map(([of, { name, words }]) => ({ by, of, name, share: words / total }));
  });

  // Two whole rounds of hardly anything new, and not the first two
  const round = ids.filter((id) => there(id, turns.length - 2 * ids.length)).length;
  const lately = turns.slice(-2 * round).flatMap((t) => t.parts ?? []);
  const fresh = lately.filter((p) => p.kind === "new").reduce((n, p) => n + p.words, 0) / lately.reduce((n, p) => n + p.words, 0);
  const circles = round > 1 && turns.length >= 3 * round && fresh < IN_CIRCLES ? fresh : null;

  return { turns, agreement, people, echoes, circles };
}

// 1 when everyone is in the same place, 0 when they're as far apart as it goes
function agreementOf(stances: number[]) {
  const gaps = stances.flatMap((a, i) => stances.slice(i + 1).map((b) => Math.abs(a - b)));
  return 1 - average(gaps) / 6;
}
