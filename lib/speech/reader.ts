// Reads messages aloud, one at a time. The only thing in the app that makes a
// sound, so two voices never overlap: not in this tab, and not between tabs.
import { NotAllowed, speak } from "@/lib/voice";
import { postSpeech, speechChoice } from "./browser";
import { cleanForSpeech } from "./text";

export interface ReadableLine {
  id: string;
  personaId: string;
  content: string;
}

export interface ReaderEvents {
  onLine(id: string | null): void; // whose turn it is to be heard
  onNote(title: string, text: string): void;
  onTaken(): void; // another tab has started reading
  seatOf(personaId: string): number;
  hasVoice(personaId: string): boolean; // was given one of its own
}

interface ClipInfo {
  id: string;
  seconds: number;
}

const TIP = "agent-arena-voice-tip";

// "silent": there was nothing in it to say
export type Outcome = "read" | "silent" | "stopped";

export class Reader {
  rate = 1;
  private queue: ReadableLine[] = [];
  private going = false;
  private now: { id: string; abort: AbortController; outcome: Promise<Outcome> } | null = null;
  private clips = new Map<string, Promise<ClipInfo | null>>();
  private audio: HTMLAudioElement | null = null;
  private held = false;
  private failures = 0;
  private told = false;
  private tabs: BroadcastChannel | null = null;

  constructor(private events: ReaderEvents) {}

  // The last tab to start is the one that's heard
  claim() {
    if (!this.tabs) {
      this.tabs = new BroadcastChannel("agent-arena-voice");
      this.tabs.onmessage = () => {
        this.stop();
        this.events.onTaken();
      };
    }
    this.tabs.postMessage("mine");
    this.failures = 0;
    this.told = false;
  }

  // Reads it once everything before it is done
  async add(line: ReadableLine) {
    this.queue.push(line);
    if (this.going) {
      // Only the next one is made ahead: more could be paid for and never heard
      if (this.queue.length === 1) this.prepare(line);
      return;
    }
    this.going = true;
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      if (this.queue[0]) this.prepare(this.queue[0]);
      await this.read(next);
    }
    this.going = false;
  }

  prepare(line: ReadableLine): Promise<ClipInfo | null> {
    if (!this.usesService(line)) return Promise.resolve(null);
    const key = `${line.id}:${line.content}`;
    let clip = this.clips.get(key);
    if (!clip) {
      clip = postSpeech(`/api/messages/${line.id}/speech`, { speech: speechChoice() }).then(async (res) => (await res.json()).clip);
      clip.catch(() => this.clips.delete(key)); // worth another go the next time it's needed
      this.clips.set(key, clip);
    }
    return clip;
  }

  private usesService(line: ReadableLine) {
    return this.failures < 2 && Boolean(speechChoice() || this.events.hasVoice(line.personaId));
  }

  // Asking for the line that's being read already picks it up where it was
  // held. `onStart` hears how long it will take, when that's known.
  read(line: ReadableLine, onStart?: (seconds: number | null) => void): Promise<Outcome> {
    if (this.now?.id === line.id) {
      this.resume();
      return this.now.outcome;
    }
    this.now?.abort.abort();
    this.resume(); // the browser's voices stay held until they're told
    const abort = new AbortController();
    const outcome = this.perform(line, abort.signal, onStart).finally(() => {
      if (this.now?.abort !== abort) return;
      this.now = null;
      this.events.onLine(null);
    });
    this.now = { id: line.id, abort, outcome };
    return outcome;
  }

  private async perform(line: ReadableLine, signal: AbortSignal, onStart?: (seconds: number | null) => void): Promise<Outcome> {
    const text = cleanForSpeech(line.content);
    if (!text) return "silent";
    try {
      const clip = await this.prepare(line);
      if (signal.aborted) return "stopped";
      if (clip) {
        const res = await fetch(`/api/clips/${clip.id}`, { signal });
        if (!res.ok) throw new Error("The recording is gone");
        await this.play(await res.blob(), signal, () => {
          this.events.onLine(line.id);
          onStart?.(clip.seconds);
        });
        this.failures = 0;
        return signal.aborted ? "stopped" : "read";
      }
      if (this.failures === 0 && !localStorage.getItem(TIP)) {
        localStorage.setItem(TIP, "seen");
        this.tell("Reading with this browser’s voices", "There are better ones under Voices in Settings.");
      }
    } catch (error) {
      if (signal.aborted) return "stopped";
      if ((error as { status?: number }).status === 404) return "silent"; // the message is gone
      this.failures++;
      this.tell("Reading with this browser’s voices instead", (error as Error).message);
    }
    this.events.onLine(line.id);
    onStart?.(null);
    try {
      await this.whenAllowed(() => speak(line.personaId, this.events.seatOf(line.personaId), text, this.rate, signal), signal);
    } catch (error) {
      this.told = false;
      this.tell("Nothing can be read aloud", (error as Error).message);
      return signal.aborted ? "stopped" : "silent";
    }
    return signal.aborted ? "stopped" : "read";
  }

  // Said once, not with every line
  private tell(title: string, text: string) {
    if (!this.told) this.events.onNote(title, text);
    this.told = true;
  }

  // Also used to try out a voice
  play(sound: Blob, signal: AbortSignal, onStart?: () => void): Promise<void> {
    // Always the same one: a phone lets it go on once the user has tapped
    const audio = (this.audio ??= new Audio());
    const url = URL.createObjectURL(sound);
    audio.src = url;
    audio.defaultPlaybackRate = audio.playbackRate = this.rate;
    return this.whenAllowed(
      () =>
        new Promise<void>((resolve, reject) => {
          const end = () => {
            audio.pause();
            audio.removeAttribute("src"); // so resume() can't bring it back
            resolve();
          };
          if (signal.aborted) return end();
          signal.addEventListener("abort", end, { once: true });
          audio.onended = () => resolve();
          audio.onerror = () => (signal.aborted ? resolve() : reject(new Error("The sound could not be played")));
          onStart?.();
          onStart = undefined;
          if (this.held) return; // resume() starts it
          audio.play().catch((error: Error) => {
            if (error.name === "NotAllowedError") reject(new NotAllowed());
            else if (error.name !== "AbortError") reject(error);
          });
        }),
      signal
    ).finally(() => URL.revokeObjectURL(url));
  }

  // A browser makes no sound on a page nobody has touched yet
  private async whenAllowed(start: () => Promise<void>, signal: AbortSignal): Promise<void> {
    try {
      await start();
    } catch (error) {
      if (!(error instanceof NotAllowed)) throw error;
      this.events.onNote("Click anywhere to hear them", "The browser waits for that before it makes a sound.");
      await new Promise<void>((resolve) => {
        for (const event of ["pointerdown", "keydown"]) window.addEventListener(event, () => resolve(), { once: true, signal });
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      if (!signal.aborted) await start();
    }
  }

  setRate(rate: number) {
    this.rate = rate;
    if (this.audio) this.audio.playbackRate = rate;
  }

  // With nobody reading there's nothing to hold, and the browser's voices would
  // stay paused on every page after this one
  hold() {
    if (!this.now) return;
    this.held = true;
    this.audio?.pause();
    window.speechSynthesis?.pause();
  }

  resume() {
    if (!this.held) return;
    this.held = false;
    if (this.audio?.src && !this.audio.ended) this.audio.play().catch(() => {});
    window.speechSynthesis?.resume();
  }

  stop() {
    this.queue = [];
    this.now?.abort.abort();
    this.now = null;
    this.resume();
    this.events.onLine(null);
  }

  close() {
    this.stop();
    this.tabs?.close();
    this.tabs = null;
  }
}
