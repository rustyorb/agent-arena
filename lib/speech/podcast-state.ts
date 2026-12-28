// What the page hears about a podcast. Shared by both sides.
export interface PodcastQuote {
  lines: number;
  ready: number; // read aloud before, so they cost nothing more
  minutes: number;
  costUsd: number;
  unpriced: number; // lines on a service that doesn't say what it charges
  refusal: string | null; // why it can't be made
  made: boolean; // the finished one is still the same as this one would be
}

export interface PodcastState {
  status: "making" | "ready" | "failed";
  done: number;
  total: number;
  error: string | null;
}
