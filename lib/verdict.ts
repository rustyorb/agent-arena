// What a judge says about a round, and how that adds up. Safe to import in the
// browser.
import type { Message } from "@/lib/generated/prisma/client";

export const MARKS = ["logic", "persuasion", "style"] as const;
export type Marks = Record<(typeof MARKS)[number], number>; // 0 to 10 each

export interface CheckedClaim {
  name: string; // who said it
  claim: string;
  result: "holds_up" | "wrong" | "unclear";
  url?: string;
  title?: string;
}

export interface Verdict {
  round: number;
  final: boolean;
  scores: Array<Marks & { personaId: string; name: string; quip: string }>;
  line?: string; // one sentence on the round
  claims?: CheckedClaim[]; // unset when nothing was looked up
  checkFailed?: boolean; // it should have been
  winner?: { personaId: string; name: string; statement: string };
}

export interface Scoreboard {
  rounds: number;
  lastJudgedCount: number;
  history: Array<Record<string, Marks>>; // by round, then by persona
  // Averages over the rounds each was scored in. `total` is out of 30.
  totals: Record<string, Marks & { name: string; total: number }>;
  winner?: Verdict["winner"];
}

// `messages`: the chat it belongs to, when there is one
export function readScoreboard(json: string | null, messages: Line[] = []): Scoreboard {
  const board: Scoreboard = { rounds: 0, lastJudgedCount: 0, totals: {}, ...JSON.parse(json || "{}") };
  // It used to keep only sums. The verdicts still say who got what in which
  // round. Without them, call it so many average rounds.
  if (!board.history) {
    const { rounds, history, totals } = fromVerdicts(messages, board.totals);
    if (rounds && Object.keys(board.totals).every((id) => totals[id])) return { ...board, rounds, history, totals };
    const average = Object.fromEntries(
      Object.entries(board.totals).map(([id, t]) => [id, marks((m) => t[m] / Math.max(1, board.rounds))])
    );
    board.history = Array.from({ length: board.rounds }, () => average);
    addUp(board, Object.fromEntries(Object.entries(board.totals).map(([id, t]) => [id, t.name])));
  }
  return board;
}

type Line = Pick<Message, "personaId" | "personaName" | "content" | "isJudge" | "verdict">;

// Verdicts from before they kept their scoreboard still have the marks: in
// what the card shows, or, older still, in their text:
// "**Ann** — Logic 7/10 · Persuasion 8/10 · Style 6/10"
export function fromVerdicts(messages: Line[], known: Scoreboard["totals"]): Scoreboard {
  const ids = new Map(Object.entries(known).map(([id, t]) => [t.name, id]));
  messages.forEach((m) => { if (!m.isJudge && !ids.has(m.personaName)) ids.set(m.personaName, m.personaId); });

  const history = messages.filter((m) => m.isJudge).map(({ content, verdict }): Record<string, Marks> => {
    if (verdict) return Object.fromEntries((JSON.parse(verdict) as Verdict).scores.map(({ personaId, logic, persuasion, style }) => [personaId, { logic, persuasion, style }]));
    const lines = content.matchAll(/^\*\*(.+?)\*\* — Logic ([\d.]+)\/10 · Persuasion ([\d.]+)\/10 · Style ([\d.]+)\/10/gm);
    return Object.fromEntries([...lines].flatMap(([, name, logic, persuasion, style]) =>
      ids.has(name) ? [[ids.get(name)!, { logic: Number(logic), persuasion: Number(persuasion), style: Number(style) }]] : []));
  });
  const board: Scoreboard = { rounds: history.length, lastJudgedCount: Infinity, history, totals: {} };
  addUp(board, Object.fromEntries([...ids].map(([name, id]) => [id, name])));
  return board;
}

export const marks = (of: (mark: keyof Marks) => number) =>
  Object.fromEntries(MARKS.map((m) => [m, of(m)])) as Marks;

export function addUp(board: Scoreboard, names: Record<string, string>) {
  const known = { ...Object.fromEntries(Object.entries(board.totals).map(([id, t]) => [id, t.name])), ...names };
  board.totals = {};
  for (const id of new Set(board.history.flatMap((round) => Object.keys(round)))) {
    const rounds = board.history.flatMap((round) => round[id] ?? []);
    const average = marks((m) => rounds.reduce((n, r) => n + r[m], 0) / rounds.length);
    board.totals[id] = { ...average, name: known[id] ?? "Someone", total: average.logic + average.persuasion + average.style };
  }
}

// Whoever has the best average, unless it's a tie. Averages are rounded, so the
// same points can come out a hair apart.
export function leader(board: Scoreboard): { personaId: string; name: string } | undefined {
  const [first, second] = Object.entries(board.totals).sort(([, a], [, b]) => b.total - a.total);
  if (!first || (second && first[1].total - second[1].total < 1e-6)) return;
  return { personaId: first[0], name: first[1].name };
}

export const RESULTS: Record<CheckedClaim["result"], string> = {
  holds_up: "Holds up", wrong: "Doesn’t hold up", unclear: "Couldn’t tell",
};

// For exports, and anywhere without the card
export function verdictText(v: Verdict): string {
  return [
    v.final ? "🏛️ Final verdict" : `⚖️ Round ${v.round}`,
    ...v.scores.map((s) => `**${s.name}**: logic ${s.logic}, persuasion ${s.persuasion}, style ${s.style}${s.quip && `. ${s.quip}`}`),
    v.line && `\n${v.line}`,
    v.claims?.length && `\nChecked:\n${v.claims.map((c) => `- ${c.name}: ${c.claim} ${RESULTS[c.result]}${c.url ? ` (${c.url})` : ""}`).join("\n")}`,
    v.winner && `\n🏆 Winner: ${v.winner.name}. ${v.winner.statement}`,
  ].filter(Boolean).join("\n");
}
