import { NextResponse } from "next/server";
import { goingOn, stopEverything } from "@/lib/stop-everything";

// GET /api/runs/stop: what a POST would stop
export async function GET() {
  return NextResponse.json(await goingOn());
}

// POST /api/runs/stop: stops every chat at once, scheduled ones included.
// Answers with { stopped, failed }.
export async function POST() {
  return NextResponse.json(await stopEverything());
}
