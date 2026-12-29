/**
 * Cuts the bytes of a long MP3 or WAV file into pieces that decode on their own, so an hour of music is never raw sound all at once
 * (1.4 GB). Whole frames are copied, nothing is encoded again. A file with anything in it that is not fully understood gives null:
 * it is decoded whole, as ever.
 */
export interface SongCut {
  /** With the padding an encoder may have added. */
  durationS: number;
  /** A file that holds the sound from `startS` to `endS` and a little on both sides. Decoded at `rate`, it begins at song time `fromS`: a whole sample at that rate. */
  piece(startS: number, endS: number, rate: number): { data: ArrayBuffer; fromS: number };
  /** The file's own first `lengthS`, as they are: a piece can be compared with them. */
  opening(lengthS: number): ArrayBuffer;
}
interface Frames { sampleRate: number; /** Samples per frame. */ unit: number; count: number; bytes(from: number, to: number): Uint8Array[]; opening(to: number): Uint8Array }

/** Is this twice the same moment? Pieces are only trusted if it is. */
export const sameSound = (a: Float32Array, b: Float32Array) => a.length > 0 && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 0.01);

/** Sound on both sides of a piece that is decoded with it: what a decoder and a resampler need to settle. */
const LEAD_S = 0.5, TAIL_S = 0.1;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const text = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function join(parts: Uint8Array[]): ArrayBuffer {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}

/** Null: decode it whole, because it is shorter than `atLeastS` (found out from its first frame) or not surely understood. */
export function cutSong(file: Uint8Array, atLeastS = 0): SongCut | null {
  const f = wavFrames(file) ?? mp3Frames(file, atLeastS);
  if (!f || (f.count * f.unit) / f.sampleRate < atLeastS) return null;
  return {
    durationS: (f.count * f.unit) / f.sampleRate,
    piece(startS, endS, rate) {
      const shared = f.sampleRate / gcd(rate, f.sampleRate), step = shared / gcd(shared, f.unit); // so many frames apart, the file's and the context's samples meet
      const from = Math.max(0, Math.floor(((startS - LEAD_S) * f.sampleRate) / f.unit / step) * step);
      const to = Math.min(f.count, Math.ceil(((endS + TAIL_S) * f.sampleRate) / f.unit) + 2);
      if (to <= from) throw new Error('This part of the song could not be read.');
      return { data: join(f.bytes(from, to)), fromS: (from * f.unit) / f.sampleRate };
    },
    opening: (lengthS) => join([f.opening(Math.min(f.count, Math.ceil((lengthS * f.sampleRate) / f.unit) + 2))]),
  };
}

const RATES = [[11025, 12000, 8000], [], [22050, 24000, 16000], [44100, 48000, 32000]]; // by the version bits: 2.5, unused, 2, 1
const KBPS_1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], KBPS_2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
interface Mp3Header { size: number; sampleRate: number; version: number; mono: boolean }
/** A layer III frame header, or null: also for one of no stated bit rate ("free format"). */
function mp3Header(b: Uint8Array, o: number): Mp3Header | null {
  if (b[o] !== 0xff || (b[o + 1] & 0xe6) !== 0xe2 || o + 4 > b.length) return null;
  const version = (b[o + 1] >> 3) & 3, kbps = (version === 3 ? KBPS_1 : KBPS_2)[b[o + 2] >> 4], sampleRate = RATES[version][(b[o + 2] >> 2) & 3];
  if (!kbps || !sampleRate) return null;
  return { size: Math.floor(((version === 3 ? 144000 : 72000) * kbps) / sampleRate) + ((b[o + 2] >> 1) & 1), sampleRate, version, mono: b[o + 3] >> 6 === 3 };
}

/** An MP3's frames. A piece is the file's own first frame and then the frames asked for: a decoder drops as much of a piece as of the whole file. */
function mp3Frames(b: Uint8Array, atLeastS: number): Frames | null {
  let at = 0;
  if (b.length > 10 && text(b, 0, 3) === 'ID3') {
    if ((b[6] | b[7] | b[8] | b[9]) & 0x80) return null;
    at = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) + (b[5] & 0x10 ? 10 : 0);
  }
  const first = mp3Header(b, at); if (!first) return null;
  const { size, version, mono, sampleRate } = first, unit = version === 3 ? 1152 : 576, begin = at;
  const tag = 4 + (version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17), tagged = /^(Xing|Info)$/.test(text(b, begin + tag, 4)), v = viewOf(b); // a first frame without sound that counts the others
  if (text(b, begin + 36, 4) === 'VBRI') return null;
  const flags = tagged ? v.getUint32(begin + tag + 4) : 0, about = flags & 1 ? v.getUint32(begin + tag + 8) : (b.length - begin) / size;
  if ((about * unit) / sampleRate < atLeastS * 0.9) return null; // a short song: no need to look through it
  let starts = new Uint32Array(1 << 14), count = 0;
  for (; at + 4 <= b.length; count++) {
    const h = mp3Header(b, at);
    if (!h || at + h.size > b.length) break;
    if (h.sampleRate !== sampleRate || h.version !== version || h.mono !== mono) return null;
    if (count === starts.length) { const more = new Uint32Array(count * 2); more.set(starts); starts = more; }
    starts[count] = at; at += h.size;
  }
  const last = mp3Header(b, at); // only a tag, or a last frame that was cut short, may follow
  if (count < 3 || (at < b.length && !(last && at + last.size > b.length) && !/^(TAG|APETAGEX|LYRICSBEGIN)/.test(text(b, at, Math.min(11, b.length - at))))) return null;
  return {
    sampleRate, unit, count: count - 1, // the first frame goes in front of every piece
    bytes(from, to) {
      const start = starts[from + 1], end = to + 1 < count ? starts[to + 1] : at, intro = b.slice(begin, begin + size), w = viewOf(intro);
      if (flags & 1) w.setUint32(tag + 8, to - from); // the counts of this piece
      if (flags & 2) w.setUint32(tag + (flags & 1 ? 12 : 8), size + end - start);
      return [intro, b.subarray(start, end)];
    },
    opening: (to) => b.subarray(0, to + 1 < count ? starts[to + 1] : at),
  };
}

/** A plain WAV's samples (whole numbers or floats, not compressed). */
function wavFrames(b: Uint8Array): Frames | null {
  if (b.length < 44 || text(b, 0, 4) !== 'RIFF' || text(b, 8, 4) !== 'WAVE') return null;
  const v = viewOf(b); let format: Uint8Array | null = null;
  for (let o = 12; o + 8 <= b.length;) {
    const id = text(b, o, 4), size = v.getUint32(o + 4, true);
    if (id === 'fmt ') { if (size < 16 || o + 8 + size > b.length) return null; format = b.subarray(o, o + 8 + size); }
    if (id === 'data') {
      if (!format || !size || o + 8 + size > b.length) return null; // no format, or a size that can't be true
      const f = viewOf(format), kind = f.getUint16(8, true), channels = f.getUint16(10, true), sampleRate = f.getUint32(12, true), unit = f.getUint16(20, true), bits = f.getUint16(22, true), data = o + 8, fmt = format;
      if (![1, 3, 0xfffe].includes(kind) || !sampleRate || !unit || unit !== (channels * bits) / 8) return null;
      return {
        sampleRate, unit: 1, count: Math.floor(size / unit),
        bytes(from, to) {
          const n = (to - from) * unit, head = new Uint8Array(20 + fmt.length), h = viewOf(head);
          head.set(b.subarray(0, 12)); h.setUint32(4, head.length - 8 + n, true); head.set(fmt, 12); head.set(b.subarray(o, o + 4), 12 + fmt.length); h.setUint32(16 + fmt.length, n, true);
          return [head, b.subarray(data + from * unit, data + to * unit)];
        },
        opening(to) { return new Uint8Array(join(this.bytes(0, to))); },
      };
    }
    o += 8 + size + (size & 1);
  }
  return null;
}
