// Changing what's been said. Agents keep their own memory of a chat, so any of
// this makes them start theirs over.
import { scoresAfter } from "@/lib/branches";
import { prisma } from "@/lib/db";
import { HUMAN_ID, NARRATOR_ID } from "@/lib/outsiders";
import { deleteClipFiles } from "@/lib/speech/clips";

export const WRITTEN_BY_USER = "written by you";

// Puts a line in the chat as the user, the narrator, or any persona
export async function addMessage(conversationId: string, personaId: string, content: string) {
  const persona = await prisma.persona.findUnique({ where: { id: personaId } });
  const personaName = personaId === HUMAN_ID ? "Human" : personaId === NARRATOR_ID ? "Narrator" : persona?.name;
  if (!personaName) return null;
  const message = await prisma.message.create({
    data: { conversationId, personaId, personaName, model: persona ? WRITTEN_BY_USER : personaId, content },
  });
  // They won't remember saying it
  if (persona) await prisma.agentSession.deleteMany({ where: { conversationId, personaId } });
  return message;
}

export async function editMessage(conversationId: string, id: string, content: string) {
  await deleteClipFiles({ id, conversationId }); // they say the old words
  const { count } = await prisma.message.updateMany({ where: { id, conversationId }, data: { content } });
  await prisma.agentSession.deleteMany({ where: { conversationId } });
  return count > 0;
}

// Removes one message, or it and everything after it
export async function removeMessage(conversationId: string, id: string, andAfter = false) {
  const messages = await prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
  const at = messages.findIndex((m) => m.id === id);
  if (at < 0) return null;
  const gone = andAfter ? messages.slice(at) : [messages[at]];
  await deleteClipFiles({ id: { in: gone.map((m) => m.id) } });
  await prisma.message.deleteMany({ where: { id: { in: gone.map((m) => m.id) } } });
  await prisma.agentSession.deleteMany({ where: { conversationId } });

  const chat = await prisma.conversation.findUnique({ where: { id: conversationId } });
  const save = (scores: unknown) => prisma.conversation.update({ where: { id: conversationId }, data: { scores: scores ? JSON.stringify(scores) : null } });
  const last = messages.findLast((m) => m.isJudge);
  if (chat?.scores && last && gone.includes(last)) {
    // Its marks go with it, or the next verdict would count that round twice
    await save(scoresAfter(messages, at - 1, chat.scores));
  } else if (chat?.scores) {
    // The judge counts messages to know where it got to
    const scores = JSON.parse(chat.scores);
    const counts = (m: (typeof messages)[number]) => !m.isJudge && m.personaId !== HUMAN_ID && m.personaId !== NARRATOR_ID;
    const judged = messages.filter(counts).slice(0, scores.lastJudgedCount);
    scores.lastJudgedCount = judged.filter((m) => !gone.includes(m)).length;
    await save(scores);
  }
  return messages[at];
}

export const rewind = (conversationId: string, id: string) => removeMessage(conversationId, id, true);
