import { NextRequest, NextResponse } from "next/server";
import { branchOff, relativesOf } from "@/lib/branches";

type Context = { params: Promise<{ id: string }> };

// Answers with { isBranch, from, branches, family }. `from` is null when the
// chat it came from has been deleted.
export async function GET(_: NextRequest, { params }: Context) {
  const relatives = await relativesOf((await params).id);
  return relatives ? NextResponse.json(relatives) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

// Body: { messageId }. Makes a new chat with everything up to that message.
export async function POST(request: NextRequest, { params }: Context) {
  const { messageId } = await request.json();
  const branch = await branchOff((await params).id, String(messageId ?? ""));
  if (!branch) return NextResponse.json({ error: "That message is gone already" }, { status: 404 });
  return NextResponse.json(branch, { status: 201 });
}
