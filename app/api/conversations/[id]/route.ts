import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { chatChanged, command } from "@/lib/runner";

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

  return NextResponse.json(conversation);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const { title, topic, mode, status, budgetUsd } = body;

  const conversation = await prisma.conversation.update({
    where: { id },
    data: {
      ...(title !== undefined && { title }),
      ...(topic !== undefined && { topic }),
      ...(mode !== undefined && { mode }),
      ...(status !== undefined && { status }),
      ...(budgetUsd !== undefined && { budgetUsd: Math.max(0, Number(budgetUsd) || 0) }),
    },
  });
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
  await prisma.conversation.delete({
    where: { id },
  });

  return NextResponse.json({ success: true });
}
