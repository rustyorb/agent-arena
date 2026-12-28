// Turns a chat message into something that sounds right read aloud. Safe to
// import in the browser.
import { looksLikeAsciiArt } from "@/lib/ascii-art";

// *leans back*, [laughs softly], *Sighs.*: what somebody does, not what they
// say. Dropping words by mistake is worse than reading a direction out, so with
// a capital, where it could be a sentence, only the usual ones count.
const USUAL = /^(sighs|laughs|leans|nods|pauses|smiles|grins|shrugs|chuckles|clears|raises|adjusts|shakes|stares|whispers|gasps|smirks|rolls|winks|glances|frowns|coughs|snorts|giggles|blinks|scoffs|gestures|tilts|taps|slams|sips|narrows|mutters|mumbles|groans|gulps|claps)$/i;
const NOT_VERBS = /^(this|is|was|has|does|his|its|yes|us|always|perhaps|sometimes|unless|besides|thus|plus|less|no|some|any|every)(thing)?$/;
const isDirection = (text: string) => {
  const [first, second = ""] = text.trim().replace(/[.!?…]+$/, "").split(/\s+/);
  const verb = first.endsWith("ly") ? second : first; // "slowly nods"
  return USUAL.test(verb) || (/^[a-z]+(s|ing)$/.test(verb) && !NOT_VERBS.test(verb)) || /^(long |short |a )?(beat|pause)[.…]*$/i.test(text.trim());
};

const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3]/gu;

// Empty when there's nothing in it to say.
//
// The engines act on commands hidden in the text: Kokoro on [pause:9s], X.AI on
// [laugh] and <whisper>, Gemini on <sigh> and |oh really?|. What somebody
// writes in a chat must never work them, so none of < > [ ] | gets through.
export function cleanForSpeech(message: string): string {
  if (looksLikeAsciiArt(message)) return "";
  const text = message
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\[\]]+)\]\([^)\s]*\)/g, "$1") // a link reads as its words
    .replace(/\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi, "")
    .replace(/(^|[\s.,!?…"”])\*([^*\n]+)\*(?=$|[\s.,!?…"”])/gm, (all, before, inner, at, whole: string) => {
      const said = whole.slice(0, at + before.length).trimEnd();
      const opens = said === "" || before === "\n" || /[.!?…"”\n]$/.test(said);
      return opens && isDirection(inner) ? before : `${before}${inner}`;
    })
    .replace(/<\/?[a-z][^<>]*>/gi, " ")
    .replace(/\[([^\[\]]*)\]/g, (_, inner) => (/^\S*$|[:/]/.test(inner) || isDirection(inner) ? " " : inner))
    .replace(/^\s*(#{1,6}|>+|[-*+•]|\d+[.)])\s+/gm, "")
    .replace(/^\s*([-*_=]\s*){3,}$/gm, "")
    .replace(/(\d)\s*\/\s*10\b/g, "$1 out of 10")
    .replace(/\s*[·•]\s*/g, ", ")
    .replace(/\*+|~~|`+|(?<!\w)_+|_+(?!\w)/g, "")
    .replace(EMOJI, "")
    .replace(/[<>\[\]|{}]/g, " ");

  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").replace(/\s+([.,!?;:…])/g, "$1").trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    // A heading or a list item still needs a breath after it
    .map((line) => (/[.!?…。！？:;,"”’)—–-]$/.test(line) ? line : `${line}.`));
  return lines.join("\n");
}

// Engines take a limited amount at a time, so long messages go in pieces that
// end where a sentence does
export function splitForSpeech(text: string, most: number): string[] {
  const pieces: string[] = [];
  let piece = "";
  const add = (part: string) => {
    if (piece && piece.length + part.length > most) {
      pieces.push(piece);
      piece = "";
    }
    piece += part;
  };
  for (const { segment } of new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)) {
    if (segment.length <= most) add(segment);
    else for (const word of segment.match(/\S+\s*/g) ?? []) for (let i = 0; i < word.length; i += most) add(word.slice(i, i + most));
  }
  if (piece) pieces.push(piece);
  return pieces.map((p) => p.trim()).filter(Boolean);
}
