export const countWords = (s: string) => s.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

const SHORT = 8; // words. Anything less joins its neighbour
const TOO_SHORT = 6; // "Fair point, Ben." is like every other "Fair point"

const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });

// The sentences of a message worth comparing with others
export function splitSentences(message: string): string[] {
  const sentences: string[] = [];
  for (const { segment } of segmenter.segment(message.replace(/```[\s\S]*?(```|$)/g, " ").replace(/\s+/g, " "))) {
    const s = segment.trim();
    if (!s) continue;
    const last = sentences.length - 1;
    if (last >= 0 && (countWords(s) < SHORT || countWords(sentences[last]) < SHORT)) sentences[last] += ` ${s}`;
    else sentences.push(s);
  }
  return sentences.filter((s) => countWords(s) >= TOO_SHORT);
}

// 1 for the same thing, around 0 for nothing in common
export function likeness(a: Float32Array, b: Float32Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
