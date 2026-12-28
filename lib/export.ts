// A chat as rows, one per message, for spreadsheets and scripts. Written out
// a page at a time, so a very long chat never has to fit in memory.
import { prisma } from "@/lib/db";
import { type Message, Prisma } from "@/lib/generated/prisma/client";
import { WRITTEN_BY_USER } from "@/lib/messages";
import { isOutsider } from "@/lib/outsiders";

const PAGE = 500;

type Row = Record<string, unknown>;

// Every column of a message, plus its place in the chat and what sort it is
const COLUMNS = ["n", "kind", ...Object.values(Prisma.MessageScalarFieldEnum)];

const kindOf = (m: Message) =>
  m.isJudge ? "verdict" : isOutsider(m.personaId) ? m.personaId : m.model === WRITTEN_BY_USER ? "written by user" : "turn";

const toLine = (row: Row) => {
  const parsed = Object.fromEntries(["sources", "lookups", "verdict", "scores"].map((key) => [key, row[key] ? JSON.parse(String(row[key])) : null]));
  return `${JSON.stringify({ ...row, ...parsed })}\n`;
};

const toCells = (row: Row) => `${COLUMNS.map((name) => cell(row[name])).join(",")}\r\n`;

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "string") return String(value);
  // A spreadsheet runs text that starts like a formula. An apostrophe in front
  // makes it plain text again.
  const safe = /^\s*[=+\-@＝＋－＠]|^[\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

async function* rows(conversationId: string): AsyncGenerator<Row> {
  let n = 0;
  let last: Message | undefined;
  while (true) {
    const page = await prisma.message.findMany({
      where: {
        conversationId,
        ...(last && { OR: [{ createdAt: { gt: last.createdAt } }, { createdAt: last.createdAt, id: { gt: last.id } }] }),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: PAGE,
    });
    for (const m of page) yield { n: ++n, kind: kindOf(m), ...m };
    if (page.length < PAGE) return;
    last = page[page.length - 1];
  }
}

async function* text(conversationId: string, format: "jsonl" | "csv"): AsyncGenerator<string> {
  // Excel only reads a CSV as UTF-8 when it starts with this mark
  if (format === "csv") yield `\uFEFF${COLUMNS.join(",")}\r\n`;
  for await (const row of rows(conversationId)) yield format === "csv" ? toCells(row) : toLine(row);
}

export function exportRows(conversationId: string, format: "jsonl" | "csv"): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const lines = text(conversationId, format);
  return new ReadableStream({
    // Only when the reader is ready for more
    async pull(controller) {
      const { value, done } = await lines.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() {
      await lines.return(undefined);
    },
  });
}
