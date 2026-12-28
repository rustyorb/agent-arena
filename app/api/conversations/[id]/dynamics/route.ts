import { NextRequest, NextResponse } from "next/server";
import { readDynamics } from "@/lib/measure";

// GET /api/conversations/:id/dynamics: what has been measured so far. Measuring
// is started with the `measure` command on /run.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const reading = await readDynamics((await params).id);
  return reading ? NextResponse.json(reading) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
