// Web search for models whose vendor has none: our server asks a SearXNG
// instance, whose address is in SEARXNG_URL.
import type { Source } from "./providers/types";
import { siteOf } from "./sources";
import type { Tool } from "./tools";

export const searchServer = () => process.env.SEARXNG_URL?.trim().replace(/\/+$/, "") || undefined;

const RESULTS = 6;

// The model gets numbers instead of addresses: it can't get those wrong.
// `pages` is where the numbers are kept, for the whole turn.
export const webSearchTool = (server: string, pages: Source[]): Tool => ({
  name: "web_search",
  description: "Searches the web. Returns numbered results, each with a title, a site and an excerpt.",
  schema: {
    type: "object",
    properties: { query: { type: "string", description: "What to search for, in a few words" } },
    required: ["query"],
  },
  kind: "web",
  label: "web",
  async run({ query }, signal) {
    if (typeof query !== "string" || !query.trim()) throw new Error("Say what to search for, in `query`.");
    const res = await fetch(`${server}/search?${new URLSearchParams({ q: query, format: "json" })}`, { signal }).catch((error) => {
      throw new Error(signal.aborted ? "The search took too long." : "The search server can't be reached.", { cause: error });
    });
    // Its own default is to answer browsers only
    if (res.status === 403) throw new Error("The search server refused. It needs the json format switched on in its settings.");
    if (!res.ok) throw new Error(`The search server answered with an error (${res.status}).`);
    const found = ((await res.json()).results ?? []).filter((r: any) => /^https?:\/\//.test(r.url)).slice(0, RESULTS);
    if (!found.length) return "Nothing found.";
    return found
      .map((r: any) => {
        let at = pages.findIndex((p) => p.url === r.url);
        if (at < 0) at = pages.push({ url: r.url, title: r.title || "", quote: r.content || undefined }) - 1;
        const when = r.publishedDate ? `, ${String(r.publishedDate).slice(0, 10)}` : "";
        return `[${at + 1}] ${r.title} (${siteOf(r.url)}${when})\n${r.content || "No excerpt."}`;
      })
      .join("\n\n")
      // Small models have forgotten by now
      .concat("\n\n(Put the number right after whatever you take from these, like [1].)");
  },
});
