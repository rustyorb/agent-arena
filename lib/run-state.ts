// What the server tells a page about a chat it's driving. Shared by both sides.
import type { Message } from "@/lib/generated/prisma/client";

export type RunStatus = "idle" | "scheduled" | "running" | "pausing" | "paused" | "waiting";

export interface LiveTurn {
  personaId: string;
  content: string;
  thinking: string;
  startedAt: string;
}

export interface RunState {
  status: RunStatus;
  note: string | null;
  delay: number;
  turnsLeft: number | null;
  startAt: string | null;
  daily: boolean;
  whispers: Record<string, string>;
  nextSpeakerId: string | null;
  live: LiveTurn | null;
  judging: boolean;
}

export type RunEvent =
  | { type: "state"; data: RunState }
  | { type: "thinking" | "content"; data: string } // more of the live turn
  | { type: "changed" } // messages or the chat itself: load it again
  | { type: "spoke"; data: { personaId: string; content: string; message: Message } }
  | { type: "error"; data: string };

export type RunCommand =
  // Fields left out keep what a paused or scheduled run had. null clears them.
  | { action: "start"; delay?: number; turns?: number | null; startAt?: string | null; daily?: boolean }
  | { action: "turn" | "pause" | "stop" | "verdict" }
  | { action: "redo"; messageId: string } // take it back from here and have them say it again
  | { action: "set"; delay?: number; whispers?: Record<string, string>; nextSpeakerId?: string | null };
