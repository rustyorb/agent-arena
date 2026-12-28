import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { addMessage } from "@/lib/messages";
import { NARRATOR_ID } from "@/lib/outsiders";
import { chatChanged, command } from "@/lib/runner";
import { deleteClipFiles, speechSpend } from "@/lib/speech/clips";
import { cancelPodcast } from "@/lib/speech/podcast";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ ...conversation, speech: await speechSpend(id) });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const { title, topic, mode, status, budgetUsd, direction, personas, judgeId } = body;

  const before = await prisma.conversation.findUnique({ where: { id } });
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (personas !== undefined && (!Array.isArray(personas) || new Set(personas).size < 2)) {
    return NextResponse.json({ error: "A chat needs at least two members" }, { status: 400 });
  }

  const conversation = await prisma.conversation.update({
    where: { id },
    data: {
      ...(title !== undefined && { title }),
      ...(topic !== undefined && { topic }),
      // What there was to be for or against belonged to the old topic
      ...(topic !== undefined && topic !== before.topic && { proposition: null }),
      ...(mode !== undefined && { mode }),
      ...(status !== undefined && { status }),
      ...(direction !== undefined && { direction: String(direction ?? "").trim() || null }),
      ...(personas !== undefined && { personas: JSON.stringify([...new Set(personas)]) }),
      ...(judgeId !== undefined && { judgeId: judgeId || null }),
      ...(budgetUsd !== undefined && { budgetUsd: Math.max(0, Number(budgetUsd) || 0) }),
    },
  });

  // The others should notice who came and went, and that the subject changed
  const was: string[] = JSON.parse(before.personas);
  const now: string[] = JSON.parse(conversation.personas);
  const moved = await prisma.persona.findMany({ where: { id: { in: [...was, ...now] } } });
  const names = (ids: string[]) => moved.filter((p) => ids.includes(p.id)).map((p) => p.name).join(" and ");
  const joined = names(now.filter((p) => !was.includes(p)));
  const left = names(was.filter((p) => !now.includes(p)));
  const started = (await prisma.message.count({ where: { conversationId: id } })) > 0;
  const news = [
    joined && `${joined} joined the conversation.`,
    left && `${left} left the conversation.`,
    topic !== undefined && topic !== before.topic && `The conversation turns to something else: ${topic}`,
  ].filter(Boolean);
  if (started && news.length) await addMessage(id, NARRATOR_ID, news.join(" "));

  chatChanged(id);

  return NextResponse.json(conversation);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const existing = await prisma.conversation.findUnique({
    where: { id },
  });

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await command(id, { action: "stop" });
  cancelPodcast(id);
  await deleteClipFiles({ conversationId: id });
  await prisma.conversation.delete({
    where: { id },
  });

  return NextResponse.json({ success: true });
}
