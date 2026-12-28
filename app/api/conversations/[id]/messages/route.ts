import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { chatChanged } from "@/lib/runner";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json(messages);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const { content, personaId, personaName, model } = body;

  if (!content || !personaId || !personaName || !model) {
    return NextResponse.json(
      { error: "Missing required fields: content, personaId, personaName, model" },
      { status: 400 }
    );
  }

  // Verify conversation exists
  const conversation = await prisma.conversation.findUnique({
    where: { id },
  });

  if (!conversation) {
    return NextResponse.json(
      { error: "Conversation not found" },
      { status: 404 }
    );
  }

  const message = await prisma.message.create({
    data: {
      conversationId: id,
      personaId,
      personaName,
      model,
      content,
    },
  });

  chatChanged(id);
  return NextResponse.json(message, { status: 201 });
}
