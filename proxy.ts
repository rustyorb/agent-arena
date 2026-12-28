import { hostname } from "node:os";
import { NextRequest, NextResponse } from "next/server";

// The API can spend money and run agents, and has no login. This keeps other
// websites open in the same browser from calling it.
//
// A site can also point its own name at this computer, and then the browser
// takes the two for one. So only names that can't belong to a website get in:
// addresses, this computer's name, and what's in ARENA_HOSTS.
const OURS = new Set([
  "localhost",
  hostname().toLowerCase(),
  `${hostname().toLowerCase()}.local`,
  ...(process.env.ARENA_HOSTS ?? "").toLowerCase().split(/[\s,;]+/),
]);

const ours = (host: string) => {
  const name = host.toLowerCase().replace(/:\d+$/, "");
  return OURS.has(name) || /^\d+\.\d+\.\d+\.\d+$/.test(name) || /^\[[\da-f:.]+\]$/.test(name);
};

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!ours(host)) {
    return NextResponse.json({ error: `Add ${host.replace(/:\d+$/, "")} to ARENA_HOSTS in the .env file to use this address` }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (origin && request.method !== "GET" && (origin === "null" || new URL(origin).host !== host)) {
    return NextResponse.json({ error: "Not from this site" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
