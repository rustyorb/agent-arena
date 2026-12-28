// The voices that come with the browser. Free, and always there for when no
// speech service is set up or it fails.
import { hash } from "@/lib/speech/casting";
import { splitForSpeech } from "@/lib/speech/text";

const available = () => typeof window !== "undefined" && "speechSynthesis" in window;

function voices(): SpeechSynthesisVoice[] {
  const all = window.speechSynthesis.getVoices();
  const english = all.filter((v) => v.lang.startsWith("en"));
  return english.length > 0 ? english : all;
}

// Some browsers only start looking for their voices when asked
export function initVoices() {
  if (available()) window.speechSynthesis.getVoices();
}

const loaded = () =>
  new Promise<void>((resolve) => {
    if (voices().length) return resolve();
    window.speechSynthesis.addEventListener("voiceschanged", () => resolve(), { once: true });
    setTimeout(resolve, 1500);
  });

export class NotAllowed extends Error {}

// Reads `text` to the end, or until it's aborted. `seat` is the speaker's place
// in the chat, so neighbours get different voices. The pitch and pace come from
// the id: they still tell people apart where there are few voices.
export async function speak(personaId: string, seat: number, text: string, rate: number, signal: AbortSignal): Promise<void> {
  if (!available()) throw new Error("This browser can’t read aloud");
  await loaded();
  const all = voices();
  if (all.length === 0) throw new Error("This browser has no voices");
  if (signal.aborted) return;

  const h = hash(personaId);
  await new Promise<void>((resolve, reject) => {
    // Chrome goes quiet in the middle of anything long, and never says so
    const pieces = splitForSpeech(text, 200).map((piece) => {
      const utterance = new SpeechSynthesisUtterance(piece);
      utterance.voice = all[seat % all.length];
      utterance.pitch = 0.75 + (h % 7) * 0.1;
      utterance.rate = Math.min(10, (0.9 + ((h >> 3) % 5) * 0.075) * rate);
      utterance.onerror = (e) => (e.error === "not-allowed" ? reject(new NotAllowed()) : resolve());
      return utterance;
    });
    let started = false;
    pieces[0].onstart = () => { started = true; };
    // Now and then a browser never starts, and the next one would wait forever
    setTimeout(() => { if (!started && !window.speechSynthesis.paused) resolve(); }, 10_000);
    pieces.at(-1)!.onend = () => resolve();
    signal.addEventListener("abort", () => { window.speechSynthesis.cancel(); resolve(); }, { once: true });
    // Held on to by the listener above: Chrome drops an utterance nobody refers to
    pieces.forEach((piece) => window.speechSynthesis.speak(piece));
  });
}
