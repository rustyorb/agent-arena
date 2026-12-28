import { prisma } from "@/lib/db";

// Everything a chat has cost: what was said in it, reading that aloud, and what
// was spent around it (measuring, and verdicts that failed). What a branch took
// along was paid for in the chat it came from.
export async function spentOn(conversationId: string): Promise<number> {
  const [said, voices, chat] = await Promise.all([
    prisma.message.aggregate({ where: { conversationId, originId: null }, _sum: { costUsd: true } }),
    prisma.clip.aggregate({ where: { message: { conversationId } }, _sum: { costUsd: true } }),
    prisma.conversation.findUnique({ where: { id: conversationId }, select: { sideCostUsd: true } }),
  ]);
  return (said._sum.costUsd ?? 0) + (voices._sum.costUsd ?? 0) + (chat?.sideCostUsd ?? 0);
}
