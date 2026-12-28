import { NextRequest, NextResponse } from "next/server";

// The API can spend money and run agents, and has no login. This keeps other
// websites open in the same browser from calling it.
export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && request.method !== "GET" && new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Not from this site" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
