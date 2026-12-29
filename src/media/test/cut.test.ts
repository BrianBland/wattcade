// Cutting long song files: whichever pieces are asked for, together they are the whole file's sound; files that are not surely understood are left alone.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../core/rng';
import { cutSong } from '../player/cut';

const text = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
const cat = (...ps: Uint8Array[]) => { const out = new Uint8Array(ps.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of ps) { out.set(p, o); o += p.length; } return out; };
const u32 = (n: number) => Uint8Array.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);

// ---- MP3: frames with a number in them instead of sound
const VERSIONS = { 1: { bits: 3, rates: [44100, 48000, 32000], kbps: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], unit: 1152 },
  2: { bits: 2, rates: [22050, 24000, 16000], kbps: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], unit: 576 },
  2.5: { bits: 0, rates: [11025, 12000, 8000], kbps: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], unit: 576 } } as const;
type Version = keyof typeof VERSIONS;
interface Kind { version: Version; rate: number; mode: 0 | 1 | 2 | 3; crc?: boolean }
const sizeOf = (k: Kind, kbps: number, pad: number) => Math.floor(((k.version === 1 ? 144000 : 72000) * kbps) / k.rate) + pad;
function frame(k: Kind, kbps: number, pad: number, body: Uint8Array): Uint8Array {
  const v = VERSIONS[k.version], out = new Uint8Array(sizeOf(k, kbps, pad)).fill(0x55);
  out.set([0xff, 0xe0 | (v.bits << 3) | 2 | (k.crc ? 0 : 1), ((v.kbps.indexOf(kbps as never) + 1) << 4) | (v.rates.indexOf(k.rate as never) << 2) | (pad << 1), k.mode << 6]);
  out.set(body.subarray(0, out.length - 4), 4); return out;
}
/** The body's last bytes say which frame it is (even the smallest frame, 24 bytes, has room). */
const numbered = (k: Kind, kbps: number, pad: number, n: number) => { const f = frame(k, kbps, pad, new Uint8Array(0)); f.set(u32(n), f.length - 4); return f; };
const tagAt = (k: Kind) => 4 + (k.version === 1 ? (k.mode === 3 ? 17 : 32) : k.mode === 3 ? 9 : 17);
/** A first frame that counts the others; `lame`: with the encoder's delay behind it. */
function counting(k: Kind, name: 'Xing' | 'Info', flags: number, frames: number, bytes: number, lame = true): Uint8Array {
  const counts = cat(text(name), u32(flags), ...(flags & 1 ? [u32(frames)] : []), ...(flags & 2 ? [u32(bytes)] : []), ...(flags & 4 ? [new Uint8Array(100)] : []), ...(flags & 8 ? [u32(78)] : []), ...(lame ? [text('LAME3.100')] : []));
  return frame(k, k.version === 1 ? 128 : 160, 0, cat(new Uint8Array(tagAt(k) - 4), counts));
}
function song(k: Kind, count: number, kbps: (i: number) => number, pad: (i: number) => number, tag?: { name: 'Xing' | 'Info'; flags: number }): Uint8Array {
  const sound = Array.from({ length: count }, (_, i) => numbered(k, kbps(i), pad(i), i));
  return tag ? cat(counting(k, tag.name, tag.flags, count, sound.reduce((n, f) => n + f.length, 0)), ...sound) : cat(...sound);
}
/** What a decoder makes of a file of these: the numbers of its frames, and what its first frame counts. */
function decoded(file: Uint8Array, k: Kind): { frames: number[]; counts?: { name: string; frames?: number; bytes?: number } } {
  const v = VERSIONS[k.version], frames: number[] = []; let o = 0, counts;
  while (o < file.length) {
    if (file[o] !== 0xff || (file[o + 1] & 0xe0) !== 0xe0) throw new Error(`no frame at ${o}`);
    const size = sizeOf(k, v.kbps[(file[o + 2] >> 4) - 1], (file[o + 2] >> 1) & 1), f = file.subarray(o, o + size), w = new DataView(f.buffer, f.byteOffset, f.length); if (f.length !== size) throw new Error('a frame without its end');
    const name = String.fromCharCode(...f.subarray(tagAt(k), tagAt(k) + 4));
    if (!o && (name === 'Xing' || name === 'Info')) { const flags = w.getUint32(tagAt(k) + 4); counts = { name, ...(flags & 1 ? { frames: w.getUint32(tagAt(k) + 8) } : {}), ...(flags & 2 ? { bytes: w.getUint32(tagAt(k) + (flags & 1 ? 12 : 8)) } : {}) }; }
    else frames.push(w.getUint32(size - 4));
    o += size;
  }
  return { frames, counts };
}
/** Any stretch of the song, cut out: it holds these frames of the file and says from which moment on. */
function check(file: Uint8Array, k: Kind, count: number, tagged: boolean, from: number, to: number, rate: number) {
  const cut = cutSong(file)!, unit = VERSIONS[k.version].unit, { data, fromS } = cut.piece(from, to, rate), { frames, counts } = decoded(new Uint8Array(data), k);
  const first = Math.round((fromS * k.rate) / unit);
  expect(fromS * rate).toBeCloseTo(Math.round(fromS * rate), 6); // a whole sample of the player's
  expect((fromS * k.rate) / unit).toBeCloseTo(first, 6);         // and a whole frame of the file's
  // sample s of the song is in frame s / unit; the piece has frame `first` at its beginning, or in a file without a counting frame the song's first frame in its place
  if (tagged) expect(counts).toMatchObject({ name: expect.stringMatching(/Xing|Info/) }); else expect(frames[0]).toBe(0);
  const sound = tagged ? frames : [first, ...frames.slice(1)];
  expect(sound).toEqual(sound.map((_, i) => first + i));
  expect(fromS + (tagged ? 0 : unit / k.rate)).toBeLessThanOrEqual(Math.max(from, tagged ? 0 : unit / k.rate) + 1e-9);
  if (from > 0.6 + 200 * (unit / k.rate)) expect(from - fromS).toBeGreaterThanOrEqual(0.5 - 1e-9); // time for the decoder to settle
  const end = Math.min(count, Math.ceil((to * k.rate) / unit)); expect(sound.at(-1)! + 1).toBeGreaterThanOrEqual(end);
  if (counts?.frames !== undefined) expect(counts.frames).toBe(frames.length);
  if (counts?.bytes !== undefined) expect(counts.bytes).toBe(data.byteLength);
}

describe('cutting MP3 files', () => {
  const rng = makeRng(7), pick = <T>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
  const kinds = (Object.keys(VERSIONS).map(Number) as Version[]).flatMap((version) => VERSIONS[version].rates.flatMap((rate) => ([0, 1, 3] as const).map((mode) => ({ version, rate, mode }))));

  it.each(kinds)('gives the frames asked for: MPEG $version, $rate Hz, channel mode $mode', (k) => {
    const { kbps, unit } = VERSIONS[k.version], count = Math.ceil((40 * k.rate) / unit);
    for (const variable of [false, true]) for (const tag of [undefined, { name: variable ? 'Xing' : 'Info', flags: pick([1, 2, 3, 15]) } as const]) {
      const one = pick(kbps), file = song({ ...k, crc: rng() < 0.3 }, count, () => (variable ? pick(kbps) : one), () => (rng() < 0.5 ? 1 : 0), tag);
      const cut = cutSong(file)!; expect(cut).not.toBeNull();
      expect(cut.durationS).toBeCloseTo(((tag ? count : count - 1) * unit) / k.rate, 6);
      for (let i = 0; i < 12; i++) { const from = rng() * 34, to = from + 0.2 + rng() * 5; check(file, k, count, !!tag, from, to, pick([22050, 44100, 48000])); }
      check(file, k, count, !!tag, 0, 5, 48000); check(file, k, count, !!tag, 35, cut.durationS, 44100); // its beginning and its end
    }
  });

  const K: Kind = { version: 1, rate: 44100, mode: 1 }, plain = () => song(K, 400, () => 128, (i) => i % 2, { name: 'Info', flags: 15 });
  const id3 = (body: number, footer = false) => cat(text('ID3'), Uint8Array.from([4, 0, footer ? 0x10 : 0, (body >> 21) & 127, (body >> 14) & 127, (body >> 7) & 127, body & 127]), new Uint8Array(body).fill(0xff), ...(footer ? [cat(text('3DI'), new Uint8Array(7))] : []));

  it('looks past tags, at the front with a cover picture of megabytes and with a footer, and at the end', () => {
    const file = plain(), same = cutSong(file)!.piece(3, 6, 48000);
    for (const [name, full] of Object.entries({ cover: cat(id3(3_000_000), file), footer: cat(id3(900, true), file), v1: cat(file, text('TAG'), new Uint8Array(125)), ape: cat(file, text('APETAGEX'), new Uint8Array(500)), lyrics: cat(file, text('LYRICSBEGIN'), new Uint8Array(90), text('LYRICS200TAG'), new Uint8Array(125)) })) {
      const cut = cutSong(full); expect(cut, name).not.toBeNull(); expect(cut!.piece(3, 6, 48000), name).toEqual(same);
    }
  });
  it('gives the opening as it is in the file, tag and all', () => {
    const file = cat(id3(5000), plain()), opening = new Uint8Array(cutSong(file)!.opening(5));
    expect(opening).toEqual(file.slice(0, opening.length)); expect(decoded(opening.slice(5010), K).frames.length).toBeGreaterThanOrEqual(Math.ceil((5 * 44100) / 1152));
  });
  it('cuts a file whose last frame is missing its end, up to there', () => {
    const file = plain(), cut = cutSong(file.subarray(0, file.length - 100))!; expect(cut.durationS).toBeCloseTo((399 * 1152) / 44100, 6);
    expect(decoded(new Uint8Array(cut.piece(9, 99, 48000).data), K).frames.at(-1)).toBe(398);
  });

  const glued = (k: Kind) => cat(plain(), song(k, 200, () => 128, () => 0));
  it.each<[string, () => Uint8Array]>([
    ['garbage between two frames', () => { const f = plain(), at = frame(K, 128, 0, new Uint8Array(0)).length; return cat(f.subarray(0, at), Uint8Array.from([1, 2, 3]), f.subarray(at)); }],
    ['one broken header', () => { const f = plain(); f[frame(K, 128, 0, new Uint8Array(0)).length] = 0; return f; }],
    ['zeros after the last frame', () => cat(plain(), new Uint8Array(5000))],
    ['a second song of another sample rate', () => glued({ ...K, rate: 48000 })],
    ['a second song of another version', () => glued({ version: 2, rate: 22050, mode: 1 })],
    ['a second song with one channel', () => glued({ ...K, mode: 3 })],
    ['a second song with its own tag', () => cat(plain(), id3(300), plain())],
    ['no stated bit rate', () => { const f = plain(); for (let i = 0; i + 4 < f.length; i++) if (f[i] === 0xff && f[i + 1] === 0xfb) f[i + 2] &= 0x0f; return f; }],
    ['an ID3 size that can not be', () => { const f = cat(id3(200), plain()); f[8] = 0xff; return f; }],
    ['a tag that is longer than the file', () => { const f = cat(id3(200), plain()); f[6] = 0x7f; return f; }],
    ['another way of counting (VBRI)', () => { const f = plain(); f.fill(0, 4, 100); f.set(text('VBRI'), 36); return f; }],
    ['another format', () => cat(text('fLaC'), new Uint8Array(90_000))],
    ['only a few bytes', () => plain().subarray(0, 700)],
    ['nothing', () => new Uint8Array(0)],
  ])('leaves a file alone that has %s', (_, make) => { expect(cutSong(make())).toBeNull(); });
  it('leaves layers I and II alone', () => { for (const layer of [4, 6]) { const f = plain(); for (let i = 0; i + 4 < f.length; i++) if (f[i] === 0xff && f[i + 1] === 0xfb) f[i + 1] = 0xf9 | layer; expect(cutSong(f)).toBeNull(); } });

  it('tells a short song by its first frame', () => {
    const file = plain(), length = (400 * 1152) / 44100; // 10.4 s
    expect(cutSong(file, length - 0.01)).not.toBeNull(); expect(cutSong(file, length + 0.01)).toBeNull();
    expect(cutSong(new Proxy(file, { get: (f, key) => { if (typeof key === 'string' && Number(key) > 500) throw new Error('looked further'); const v = Reflect.get(f, key, f); return typeof v === 'function' ? v.bind(f) : v; } }), 60)).toBeNull();
  });
});

describe('cutting WAV files', () => {
  const rng = makeRng(8), le = (n: number, bytes: number) => Uint8Array.from({ length: bytes }, (_, i) => (n >> (8 * i)) & 255);
  const chunk = (id: string, body: Uint8Array, size = body.length) => cat(text(id), le(size, 4), body, new Uint8Array(body.length & 1));
  const fmt = (kind: number, channels: number, rate: number, bits: number, more = new Uint8Array(0)) => chunk('fmt ', cat(le(kind, 2), le(channels, 2), le(rate, 4), le((rate * channels * bits) / 8, 4), le((channels * bits) / 8, 2), le(bits, 2), more));
  const wav = (...chunks: Uint8Array[]) => { const body = cat(text('WAVE'), ...chunks); return cat(text('RIFF'), le(body.length, 4), body); };
  const noise = (n: number) => Uint8Array.from({ length: n }, () => Math.floor(rng() * 256));
  /** A plain reader of WAV files. */
  const read = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.length); let o = 12, format: Uint8Array = new Uint8Array(0); if (v.getUint32(4, true) !== b.length - 8) throw new Error('a wrong length');
    for (;;) { const size = v.getUint32(o + 4, true), body = b.subarray(o + 8, o + 8 + size), id = String.fromCharCode(...b.subarray(o, o + 4)); if (id === 'fmt ') format = body; if (id === 'data') { if (body.length !== size) throw new Error('a wrong size'); return { format, data: body }; } o += 8 + size + (size & 1); } };

  it.each([[1, 1, 44100, 16], [1, 2, 48000, 16], [1, 2, 44100, 24], [1, 2, 96000, 32], [3, 2, 44100, 32], [3, 1, 32000, 64], [0xfffe, 2, 44100, 24], [1, 1, 8000, 8]])('gives the samples asked for: format %i, %i channels, %i Hz, %i bits', (kind, channels, rate, bits) => {
    const block = (channels * bits) / 8, sound = noise(3 * rate * block), format = fmt(kind, channels, rate, bits, kind === 0xfffe ? noise(24) : new Uint8Array(0));
    const cut = cutSong(wav(chunk('bext', noise(603)), format, chunk('LIST', noise(31)), chunk('data', sound), chunk('id3 ', noise(77))))!; expect(cut.durationS).toBe(3);
    for (let i = 0; i < 12; i++) {
      const from = rng() * 2.5, to = Math.min(3, from + rng()), out = [22050, 44100, 48000][i % 3], { data, fromS } = cut.piece(from, to, out), got = read(new Uint8Array(data)), at = Math.round(fromS * rate) * block;
      expect(fromS * out).toBeCloseTo(Math.round(fromS * out), 6); expect(fromS).toBeLessThanOrEqual(Math.max(0, from - 0.5) + 1e-9); expect(fromS + got.data.length / block / rate).toBeGreaterThanOrEqual(Math.min(3, to) - 1e-9);
      expect(got.format).toEqual(format.slice(8)); expect(got.data.every((x, j) => x === sound[at + j])).toBe(true);
    }
  });

  const pcm = fmt(1, 2, 44100, 16), sound = noise(44100 * 4);
  it.each<[string, () => Uint8Array]>([
    ['a size that is longer than the file', () => wav(pcm, chunk('data', sound, sound.length + 5000))],
    ['no size, as a recording that never ended', () => wav(pcm, chunk('data', sound, 0))],
    ['the size of a stream', () => wav(pcm, chunk('data', sound, -1))],
    ['a missing end', () => wav(pcm, chunk('data', sound)).subarray(0, 90_000)],
    ['compressed sound', () => wav(fmt(2, 2, 44100, 4), chunk('data', sound))],
    ['an MP3 inside', () => wav(fmt(0x55, 2, 44100, 0), chunk('data', sound))],
    ['no format', () => wav(chunk('data', sound))],
    ['a format after the sound', () => wav(chunk('data', sound), pcm)],
    ['no sound', () => wav(pcm, chunk('LIST', noise(40)))],
    ['the 64 bit layout', () => { const f = wav(pcm, chunk('data', sound)); f.set(text('RF64')); return f; }],
  ])('leaves a file alone that has %s', (_, make) => { expect(cutSong(make())).toBeNull(); });
  it('leaves a short one alone', () => { const f = wav(pcm, chunk('data', sound)); expect(cutSong(f, 1)).not.toBeNull(); expect(cutSong(f, 1.01)).toBeNull(); });
});
