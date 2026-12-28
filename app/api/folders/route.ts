import { NextResponse } from "next/server";
import { readableFolders } from "@/lib/agents/folders";

// GET /api/folders: names only, the paths stay on the server
export async function GET() {
  return NextResponse.json(Object.keys(readableFolders()));
}
