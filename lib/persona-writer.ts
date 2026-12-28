// Writes a single persona field. The prompts, and how to read the answer back.
import { EFFORTS } from "@/lib/providers/types";

export const WRITABLE = ["name", "avatar", "systemPrompt", "position", "effort", "temperature", "maxTokens"] as const;
export type WritableField = (typeof WRITABLE)[number];

interface Field {
  label: string; // how it's called when other fields refer to it
  ask: string;
  // Turns the model's answer into a value for the form, or undefined if it's
  // no use
  read(answer: string): string | number | undefined;
  // Settings always have a value, so theirs is never a starting point
  setting?: true;
}

const line = (answer: string) =>
  answer.trim().split("\n")[0].replace(/^(name|position|stance)\s*:\s*/i, "").replace(/^["'“*]+|["'”*.]+$/g, "").trim() || undefined;

const number = (answer: string, min: number, max: number) => {
  const n = parseFloat(answer.match(/\d+(\.\d+)?/)?.[0] ?? "");
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};

export const FIELDS: Record<WritableField, Field> = {
  name: {
    label: "Name",
    ask: "The name this persona goes by in the group chat. One to three words, memorable, and unmistakably theirs. Not a job title, not a pun on AI.",
    read: line,
  },
  avatar: {
    label: "Avatar",
    ask: "One single emoji for their profile picture. Pick something specific to them over the obvious choice.",
    read: (answer) =>
      [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(answer)]
        .map((s) => s.segment)
        .find((s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)),
  },
  systemPrompt: {
    label: "System prompt",
    ask: `The instructions that make a language model become this persona. Address it directly ("You are ..."). Cover who they are, how they talk (rhythm, vocabulary, habits), what they care about, what gets under their skin, and how they treat the others in the chat. Concrete details over adjectives. One paragraph, roughly 60 to 140 words. No headings, no lists, no examples of dialogue.`,
    read: (answer) => answer.trim().replace(/^```\w*\n?|```$/g, "").replace(/^system prompt\s*:\s*/i, "").replace(/^"([\s\S]*)"$/, "$1").trim() || undefined,
  },
  position: {
    label: "Position",
    ask: "The stance they bring to conversations, in at most twelve words. What they'd argue for if you let them.",
    read: line,
  },
  effort: {
    label: "Effort",
    ask: "How hard they think before they speak. One word out of: low (shoots from the hip), medium (thinks it over), high (works it through), max (agonises).",
    read: (answer) => EFFORTS.find((level) => new RegExp(`\\b${level}\\b`, "i").test(answer)),
    setting: true,
  },
  temperature: {
    label: "Temperature",
    ask: "How loose their language is, as a number between 0.0 (always the expected word) and 2.0 (unhinged). Most people are between 0.6 and 1.2. Just the number.",
    read: (answer) => {
      const n = number(answer, 0, 2);
      return n === undefined ? undefined : Math.round(n * 10) / 10;
    },
    setting: true,
  },
  maxTokens: {
    label: "Longest reply",
    ask: "The longest reply they'd ever give, in tokens (100 is a short paragraph). Between 150 for someone terse and 2000 for someone who holds court. Just the number.",
    read: (answer) => {
      const n = number(answer.replace(/(\d)[, ](\d{3})\b/g, "$1$2"), 50, 4096);
      return n === undefined ? undefined : Math.round(n);
    },
    setting: true,
  },
};

const filled = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== "";

export function writingPrompt(field: WritableField, persona: Record<string, unknown>) {
  const { label, ask, setting } = FIELDS[field];
  const current = setting ? "" : String(persona[field] ?? "").trim();
  const others = WRITABLE.filter((other) => other !== field && filled(persona[other]))
    // On their own, settings say nothing about who somebody is
    .filter((other, _, all) => !FIELDS[other].setting || all.some((o) => !FIELDS[o].setting))
    .map((other) => `${FIELDS[other].label}: ${persona[other]}`)
    .join("\n");

  const known = others
    ? `What is already decided about this persona:\n${others}\n\nIt has to fit all of that.`
    : "Nothing else is decided about this persona yet, so surprise us.";
  const start = current
    ? `The user has started this field themselves:\n"""\n${current}\n"""\n\nThat is your seed. Keep its idea, and anything specific in it, and build it into a finished version. Take it further than they did.`
    : "The field is empty. Write it from scratch.";

  return {
    system: `You help people invent characters for a group chat where every member is an AI persona. You are writing one field of one persona.\n\nThe field: ${label}\n${ask}\n\nAnswer with the finished field and nothing else: no label, no quotation marks, no explanation, no alternatives.`,
    user: `${known}\n\n${start}`,
  };
}
