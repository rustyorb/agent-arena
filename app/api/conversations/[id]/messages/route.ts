import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { addMessage } from "@/lib/messages";
import { HUMAN_ID } from "@/lib/outsiders";
import { chatChanged } from "@/lib/runner";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return NextResponse.json(await prisma.message.findMany({ where: { conversationId: id }, orderBy: { createdAt: "asc" } }));
}

// Body: { content, personaId? }. The user speaks as themselves unless it says
// otherwise: "narrator", or any persona's id.
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const { content, personaId = HUMAN_ID } = await request.json();
  if (!String(content ?? "").trim()) return NextResponse.json({ error: "A message can't be empty" }, { status: 400 });

  const conversation = await prisma.conversation.findUnique({ where: { id } });
  if (!conversation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const message = await addMessage(id, personaId, String(content).trim());
  if (!message) return NextResponse.json({ error: "There's nobody by that id" }, { status: 400 });
  chatChanged(id);
  return NextResponse.json(message, { status: 201 });
}
