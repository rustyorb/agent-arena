// Runs once when the server starts: picks up chats that were going when it
// last stopped, and starts scheduled ones on time.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWatching } = await import("@/lib/runner");
    startWatching();
  }
}
