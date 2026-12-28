// Who gets which voice when nobody chose one. Safe to import in the browser.

// Starts from the id, so the same person tends to keep the same voice, and
// moves on while it's taken, so no two sound alike until the voices run out.
export function assignVoices(ids: string[], voices: string[], taken: Iterable<string> = []): Record<string, string> {
  const given: Record<string, string> = {};
  if (voices.length === 0) return given;
  const used = new Set(taken);
  for (const id of ids) {
    if (voices.every((v) => used.has(v))) used.clear();
    let at = hash(id) % voices.length;
    while (used.has(voices[at])) at = (at + 1) % voices.length;
    used.add((given[id] = voices[at]));
  }
  return given;
}

export function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Kokoro's best English ones, by its own grades, with no two neighbours alike
const KOKORO = "af_heart am_michael bf_emma bm_george af_bella am_fenrir bf_isabella bm_fable af_nicole am_puck af_kore af_aoede af_sarah af_nova af_alloy".split(" ");

// Lists mix languages, and a voice made for one reads the others badly
export function goodVoices(ids: string[]): string[] {
  const kokoro = KOKORO.filter((v) => ids.includes(v));
  if (kokoro.length) return kokoro;
  const english = ids.filter((id) => /(^|[-_])en([-_]|$)|^english/i.test(id));
  return english.length ? english : ids;
}
