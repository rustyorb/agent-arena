// What the server tells a page about a chat it's driving. Shared by both sides.
import type { Message } from "@/lib/generated/prisma/client";
import type { Lookup } from "@/lib/providers/types";

export type RunStatus = "idle" | "scheduled" | "running" | "pausing" | "paused" | "waiting";

export interface LiveTurn {
  personaId: string;
  content: string;
  thinking: string;
  lookups: Lookup[];
  startedAt: string;
}

// A note everybody gets once. Each is taken off the list when their turn is saved.
export interface Broadcast {
  note: string;
  waiting: string[]; // persona ids still to hear it
}

export interface RunState {
  status: RunStatus;
  note: string | null;
  delay: number;
  turnsLeft: number | null;
  startAt: string | null;
  daily: boolean;
  whispers: Record<string, string>;
  broadcast: Broadcast | null;
  nextSpeakerId: string | null;
  live: LiveTurn | null;
  nextAt: string | null; // when the pause between turns is over
  judging: boolean;
}

// More of the live turn
export type Progress =
  | { type: "thinking" | "content"; data: string }
  | { type: "aside" } // what they said so far was only on the way to a lookup
  | { type: "lookup"; data: Lookup };

// A chat with something for the kill switch to stop
export interface Going {
  id: string;
  title: string;
  what: "talking" | "retrying" | "judging" | "waiting" | "scheduled" | "recording" | "measuring";
  startAt: string | null;
}

export type RunEvent =
  | { type: "state"; data: RunState }
  | Progress
  | { type: "measured" } // there's more on the Dynamics page
  | { type: "changed" } // messages or the chat itself: load it again
  | { type: "spoke"; data: { personaId: string; content: string; message: Message } }
  | { type: "error"; data: string };

export type RunCommand =
  // Fields left out keep what a paused or scheduled run had. null clears them.
  | { action: "start"; delay?: number; turns?: number | null; startAt?: string | null; daily?: boolean }
  | { action: "turn" | "pause" | "stop" | "verdict" }
  | { action: "redo"; messageId: string } // take it back from here and have them say it again
  // What to read this chat with, as "provider/model". null = not any more. Without any, it catches up.
  | { action: "measure"; labelModel?: string | null; embedModel?: string | null; proposition?: string | null }
  // A broadcast goes to everyone in the chat right now; null takes it back
  | { action: "set"; delay?: number; whispers?: Record<string, string>; broadcast?: string | null; nextSpeakerId?: string | null };

// Both the server and the page keep the live turn this way
export function advance<T extends Pick<LiveTurn, "content" | "thinking" | "lookups">>(turn: T, event: Progress): T {
  switch (event.type) {
    case "aside":
      return { ...turn, content: "", thinking: [turn.thinking.trim(), turn.content.trim()].filter(Boolean).join("\n\n") + "\n\n" };
    case "lookup": {
      const known = turn.lookups.some((l) => l.id === event.data.id);
      return { ...turn, lookups: known ? turn.lookups.map((l) => (l.id === event.data.id ? event.data : l)) : [...turn.lookups, event.data] };
    }
    default:
      return { ...turn, [event.type]: turn[event.type] + event.data };
  }
}
