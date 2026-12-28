import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { exportRows } from "@/lib/export";
import type { Lookup, Source } from "@/lib/providers/types";
import { readList, siteOf } from "@/lib/sources";

const sourceLines = (saved: string | null) => {
  const sources = readList<Source>(saved);
  if (!sources.length) return [];
  return ["Sources:", "", ...sources.map((s, i) => `${i + 1}. [${(s.title || siteOf(s.url)).replace(/[[\]\s]+/g, " ").trim()}](<${s.url}>)`), ""];
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const format = searchParams.get("format") || "json";

  // One row per message, streamed
  if (format === "jsonl" || format === "csv") {
    if (!(await prisma.conversation.count({ where: { id } }))) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(exportRows(id, format), {
      headers: {
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="conversation-${id}.${format}"`,
      },
    });
  }

  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (format === "markdown") {
    const lines: string[] = [
      `# ${conversation.title}`,
      "",
      `**Topic:** ${conversation.topic}  `,
      `**Mode:** ${conversation.mode}  `,
      `**Created:** ${conversation.createdAt.toISOString()}  `,
      `**Messages:** ${conversation.messages.length}`,
      "",
      "---",
    ];

    for (const msg of conversation.messages) {
      lines.push(
        "",
        `### ${msg.personaName} (${msg.model})`,
        `*${msg.createdAt.toISOString()}*`,
        "",
        msg.content,
        "",
        ...sourceLines(msg.sources),
        "---"
      );
    }

    const markdown = lines.join("\n");

    return new NextResponse(markdown, {
      headers: {
        "Content-Type": "text/markdown",
        "Content-Disposition": `attachment; filename="conversation-${id}.md"`,
      },
    });
  }

  // Default: JSON format
  const messages = conversation.messages.map((m) => ({ ...m, sources: readList<Source>(m.sources), lookups: readList<Lookup>(m.lookups) }));
  const json = JSON.stringify({ ...conversation, messages }, null, 2);

  return new NextResponse(json, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="conversation-${id}.json"`,
    },
  });
}
