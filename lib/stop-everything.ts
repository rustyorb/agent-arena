// The kill switch: what is going or due in any chat, and stopping all of it.
import { prisma } from "@/lib/db";
import type { Going } from "@/lib/run-state";
import { busyChats, command, cutOff } from "@/lib/runner";
import { cancelPodcast, recording } from "@/lib/speech/podcast";

export async function goingOn(): Promise<Going[]> {
  const busy = new Map(busyChats().map((c) => [c.id, c]));
  const chats = await prisma.conversation.findMany({
    where: {
      OR: [{ id: { in: [...busy.keys(), ...recording()] } }, { run: { is: { status: { in: ["running", "pausing", "waiting", "scheduled"] } } } }],
    },
    select: { id: true, title: true, run: { select: { status: true, note: true, startAt: true } } },
  });
  return chats.map(({ id, title, run }) => ({
    id,
    title,
    startAt: run?.startAt?.toISOString() ?? null,
    what:
      busy.get(id)?.judging ? "judging"
      : run?.status === "waiting" || run?.status === "scheduled" ? run.status
      : run?.status === "running" && run.note ? "retrying" // the only note a running chat has
      : run?.status === "running" || run?.status === "pausing" || busy.has(id) ? "talking"
      : "recording",
  }));
}

export async function stopEverything(): Promise<{ stopped: Going[]; failed: Going[] }> {
  const going = await goingOn().catch((error) => {
    busyChats().forEach((c) => cutOff(c.id)); // no database, but this much can be done
    throw error;
  });
  const done = await Promise.all(going.map((chat) => stop(chat.id)));
  return { stopped: going.filter((_, i) => done[i]), failed: going.filter((_, i) => !done[i]) };
}

// One chat that can't be stopped mustn't keep the others going
async function stop(id: string): Promise<boolean> {
  try {
    if (recording().includes(id)) cancelPodcast(id);
    await command(id, { action: "stop" });
    return true;
  } catch (error) {
    console.error(`Chat ${id} did not stop cleanly:`, error);
    // The bare minimum: hang up, and see to it that nothing picks it up again
    cutOff(id);
    const off = prisma.run.updateMany({ where: { conversationId: id }, data: { status: "idle", startAt: null, daily: false } });
    const done = await off.then(() => true, () => false);
    cutOff(id);
    return done;
  }
}
