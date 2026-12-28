import { NextResponse } from "next/server";
import { mcpServers } from "@/lib/mcp";
import { searchServer } from "@/lib/web-search";

// GET /api/lookups: what personas can look things up with. Names only: how to
// reach a server stays here.
export async function GET() {
  const { servers, problem } = mcpServers();
  return NextResponse.json({ servers: Object.keys(servers), problem, webSearch: Boolean(searchServer()) });
}
