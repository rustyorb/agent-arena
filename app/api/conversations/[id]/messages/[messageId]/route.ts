import { NextRequest, NextResponse } from "next/server";
import { editMessage, removeMessage } from "@/lib/messages";
import { chatChanged } from "@/lib/runner";

type Context = { params: Promise<{ id: string; messageId: string }> };

const gone = () => NextResponse.json({ error: "That message is gone already" }, { status: 404 });

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id, messageId } = await params;
  const content = String((await request.json()).content ?? "").trim();
  if (!content) return NextResponse.json({ error: "A message can't be empty" }, { status: 400 });
  if (!(await editMessage(id, messageId, content))) return gone();
  chatChanged(id);
  return NextResponse.json({ ok: true });
}

// ?after=1 also removes everything said since
export async function DELETE(request: NextRequest, { params }: Context) {
  const { id, messageId } = await params;
  if (!(await removeMessage(id, messageId, request.nextUrl.searchParams.has("after")))) return gone();
  chatChanged(id);
  return NextResponse.json({ ok: true });
}
