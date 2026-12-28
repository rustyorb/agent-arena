// Pages a reply leans on: numbering them, showing them, and what the others in
// the chat get to see of them. Safe to import in the browser.
import type { Source } from "./providers/types";

export const readList = <T>(json: string | null | undefined): T[] => (json ? JSON.parse(json) : []);

export const siteOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url);

// A markdown link with a web address, an address by itself, or a number in
// brackets. An address may have a pair of parentheses in it, as on Wikipedia.
const ADDRESS = String.raw`https?:\/\/(?:[^\s()<>"]|\([^\s()]*\))+`;
const LINK = String.raw`!?\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\((${ADDRESS})(?:\s+"[^"\n]*")?\)`;
const BARE = String.raw`(https?:\/\/[^\s()<>"'\[\]]*[^\s()<>"'\[\].,;:!?])`;
// Some models write 【1†source】
const NUMBERS = String.raw`[\[【](\d{1,2}(?:\s*[,;]\s*\d{1,2})*)(?:†[^\]】\n]*)?[\]】]`;

// Code has brackets and addresses of its own. A block that's still being
// written has no end yet.
const CODE = "```[^]*?(?:```|$)|``[^\n]*?``|`[^`\n]+`";

// OpenAI signs the links it gives out
const unsigned = (url: string) => url.replace(/[?&]utm_source=openai$/, "");

// Everything that came up while one persona was looking for something
export class Pages {
  private found = new Map<string, { source: Source; cited: boolean }>();

  // `cited` when the vendor says the reply leans on it. Pages that were only
  // looked at count once the reply links to them.
  add(source: Source, cited: boolean) {
    const url = unsigned(source.url);
    if (!/^https?:\/\//.test(url)) return;
    const known = this.found.get(url);
    if (!known) return void this.found.set(url, { source: { ...source, url }, cited });
    known.cited ||= cited;
    known.source.title ||= source.title;
    if (source.quote && !known.source.quote?.includes(source.quote)) {
      known.source.quote = [known.source.quote, source.quote].filter(Boolean).join(" … ").slice(0, 600);
    }
  }

  // What was said so far turned out not to be the reply
  setAside() {
    for (const page of this.found.values()) page.cited = false;
  }

  // Turns every way of pointing at a page into [n], and lists the pages in that
  // order. `numbered` are results the model only knows by number. Links to
  // pages nobody looked up are left as they are.
  tidy(text: string, numbered: Source[] = []): { content: string; sources: Source[] } {
    for (const source of numbered) this.add(source, false);
    const sources: Source[] = [];
    const numberOf = (url?: string) => {
      const page = url && this.found.get(unsigned(url));
      if (!page) return;
      if (!sources.includes(page.source)) sources.push(page.source);
      return `[${sources.indexOf(page.source) + 1}]`;
    };
    const content = text
      .replace(new RegExp(`${LINK}|${BARE}|${NUMBERS}|${CODE}`, "g"), (whole, label, link, bare, numbers) => {
        if (numbers) {
          const named = numbers.split(/[,;]/).map((n: string) => numbered[Number(n) - 1]?.url);
          // A number that isn't one of theirs would end up pointing at the wrong page
          return named.every(Boolean) ? named.map(numberOf).join("") : `(${numbers})`;
        }
        const n = numberOf(link ?? bare);
        if (!n) return whole;
        // Words that are part of the sentence stay
        return !label || /^\[?\d+\]?$|^[\w-]+(\.[\w-]+)+(\/\S*)?$|^https?:/.test(label) ? n : `${label} ${n}`;
      })
      .replace(new RegExp(String.raw`\((\[\d+\](?:[,\s]*\[\d+\])*)\)|${CODE}`, "g"), (whole, cites) => cites ?? whole);
    for (const { source, cited } of this.found.values()) if (cited && !sources.includes(source)) sources.push(source);
    return { content: sources.length ? content : text, sources };
  }
}

export type Piece = { text: string } | { cite: number } | { label: string; url: string };

// Cuts a message into plain text, citations and links, for showing it
export function pieces(text: string, sources: Source[]): Piece[] {
  const out: Piece[] = [];
  let end = 0;
  for (const m of text.matchAll(new RegExp(`${LINK}|${BARE}|\\[(\\d{1,2})\\]|${CODE}`, "g"))) {
    const [whole, label, link, bare, n] = m;
    if (n ? !sources[Number(n) - 1] : !link && !bare) continue;
    out.push({ text: text.slice(end, m.index) }, n ? { cite: Number(n) } : { label: label || siteOf(link ?? bare), url: link ?? bare });
    end = m.index + whole.length;
  }
  out.push({ text: text.slice(end) });
  return out.filter((p) => !("text" in p) || p.text);
}

interface Sourced {
  content: string;
  sources?: string | null; // as saved: JSON
}

const oneLine = (text: string, longest: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > longest ? `${flat.slice(0, longest)}…` : flat;
};

// What somebody else said, with where they got it. No addresses: they cost
// tokens and get copied wrong. The wording is fixed, or prompt caches break.
export function asHeard(message: Sourced, withQuotes = false): string {
  const sources = readList<Source>(message.sources).slice(0, 5);
  if (!sources.length) return message.content;
  const list = sources.map((s, i) => {
    const quote = withQuotes && s.quote ? `, which says "${oneLine(s.quote, 300)}"` : "";
    return `[${i + 1}] ${s.title ? `${oneLine(s.title, 80)}, ` : ""}${siteOf(s.url)}${quote}`;
  });
  return `${message.content}\n(Sources: ${list.join("; ")})`;
}

// A persona's own words, given back to it. With the numbers left in, it would
// start making them up.
export function asSaid(message: Sourced): string {
  const count = readList<Source>(message.sources).length;
  return count ? message.content.replace(new RegExp(String.raw` ?\[(\d{1,2})\]|${CODE}`, "g"), (whole, n) => (Number(n) <= count ? "" : whole)) : message.content;
}
