// Everything is kept as 16-bit mono at one rate, so clips can be joined by
// putting them one after the other.
export const RATE = 24_000;
export const HEADER = 44;

const chunk = (id: string, body: Buffer) => {
  const head = Buffer.alloc(8);
  head.write(id, "latin1");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]);
};

// `about` ends up in the file's title, artist and comment fields
export function wavHeader(bytes: number, about?: { title: string; artist: string; comment: string }): Buffer {
  const format = Buffer.alloc(16);
  format.writeUInt16LE(1, 0); // plain samples
  format.writeUInt16LE(1, 2); // one channel
  format.writeUInt32LE(RATE, 4);
  format.writeUInt32LE(RATE * 2, 8);
  format.writeUInt16LE(2, 12);
  format.writeUInt16LE(16, 14);

  const text = (value: string) => Buffer.from(`${value}\0`, "utf8");
  const info = about
    ? chunk("LIST", Buffer.concat([
        Buffer.from("INFO", "latin1"),
        chunk("INAM", text(about.title)), chunk("IART", text(about.artist)), chunk("ICMT", text(about.comment)),
      ]))
    : Buffer.alloc(0);

  const data = Buffer.alloc(8);
  data.write("data", "latin1");
  data.writeUInt32LE(bytes, 4);
  const rest = Buffer.concat([Buffer.from("WAVE", "latin1"), chunk("fmt ", format), info, data]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", "latin1");
  riff.writeUInt32LE(rest.length + bytes, 4);
  return Buffer.concat([riff, rest]);
}

export interface Sound {
  pcm: Buffer; // 16-bit little-endian
  rate: number;
  channels: number;
}

export function readWav(file: Buffer): Sound {
  let format: { tag: number; channels: number; rate: number; bits: number } | undefined;
  for (let at = 12; at + 8 <= file.length; ) {
    const id = file.toString("latin1", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt ") {
      const tag = file.readUInt16LE(body);
      format = {
        tag: tag === 0xfffe ? file.readUInt16LE(body + 24) : tag,
        channels: file.readUInt16LE(body + 2), rate: file.readUInt32LE(body + 4), bits: file.readUInt16LE(body + 14),
      };
    }
    if (id === "data") {
      if (format?.tag !== 1 || format.bits !== 16) break;
      // A streamed file claims a size it couldn't know yet
      return { pcm: file.subarray(body, Math.min(file.length, body + size)), rate: format.rate, channels: format.channels };
    }
    at = body + size + (size % 2);
  }
  throw new Error("sent a sound file that can't be read");
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

// To one channel at RATE. A windowed sinc filter, cut off where the lower of
// the two rates ends.
export function normalize({ pcm, rate, channels }: Sound): Buffer {
  const n = Math.floor(pcm.length / 2 / channels);
  if (channels === 1 && rate === RATE) return pcm.subarray(0, n * 2);
  const source = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < channels; c++) source[i] += pcm.readInt16LE((i * channels + c) * 2) / channels;
  }
  const g = gcd(rate, RATE);
  const up = RATE / g;
  const down = rate / g;
  const cut = Math.min(1, RATE / rate);
  const half = Math.ceil(16 / cut);
  const table = Array.from({ length: up }, (_, phase) => {
    const weights = new Float32Array(2 * half);
    for (let k = 0; k < weights.length; k++) {
      const d = phase / up - (k - half + 1);
      const t = d * cut * Math.PI;
      weights[k] = (t ? Math.sin(t) / t : 1) * (0.5 + 0.5 * Math.cos((Math.PI * d) / (half + 1)));
    }
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => w / sum);
  });
  const out = Buffer.alloc(Math.floor((n * up) / down) * 2);
  for (let i = 0; i < out.length / 2; i++) {
    const at = i * down;
    const center = Math.floor(at / up);
    const weights = table[at % up];
    let sum = 0;
    for (let k = 0; k < weights.length; k++) sum += (source[center + k - half + 1] ?? 0) * weights[k];
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sum))), i * 2);
  }
  return out;
}

// Services differ a lot in how loud they are, and even their voices do. This
// brings a clip to the same level as all others, short of distorting it.
const LEVEL = 3300; // about -20 dB on average
export function even(pcm: Buffer): Buffer {
  let sum = 0;
  let count = 0;
  let peak = 1;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const v = Math.abs(pcm.readInt16LE(i));
    if (v > peak) peak = v;
    if (v < 200) continue; // the quiet between words
    sum += v * v;
    count++;
  }
  if (count === 0) return pcm;
  const gain = Math.min(LEVEL / Math.sqrt(sum / count), 31_000 / peak);
  const out = Buffer.alloc(pcm.length);
  for (let i = 0; i + 1 < pcm.length; i += 2) out.writeInt16LE(Math.round(pcm.readInt16LE(i) * gain), i);
  return out;
}

export const silence = (seconds: number) => Buffer.alloc(Math.round(RATE * seconds) * 2);
export const secondsOf = (bytes: number) => bytes / 2 / RATE;
