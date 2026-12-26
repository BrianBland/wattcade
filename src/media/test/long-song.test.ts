// A long song is analysed a minute at a time, with the result of the whole song. A shorter one is not touched, and one whose parts don't fit goes the usual way.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRng } from '../../core/rng';
import { analyzePcm } from '../analysis/analyze';
import { computeFrames } from '../analysis/features';
import { FrameParts } from '../analysis/parts';
import { encodeWav } from '../player/wav';
import { makeScore } from '../synth/score';
import { renderScore } from '../synth/render';
import { ANALYSIS_SR } from '../types';

const got = vi.hoisted(() => ({ parts: [] as Float32Array[] }));
vi.mock('../analysis/client', () => ({ analyzePartsInWorker: async (part: (i: number) => Promise<Float32Array | null>) => { got.parts = []; for (let i = 0; ; i++) { const p = await part(i); if (!p) return { bpm: 120 }; got.parts.push(p); } } }));
const { analyzeLong, LONG_SONG_S } = await import('../analysis/long');

vi.setConfig({ testTimeout: 20_000 }); // a second or two each, more on a busy machine

describe('the frames of a song in parts', () => {
  const song = renderScore(makeScore('edm', 3, { short: true }), ANALYSIS_SR), rng = makeRng(5);
  const inParts = (lengths: () => number) => { const p = new FrameParts(ANALYSIS_SR); for (let o = 0; o < song.length;) { const n = Math.max(1, Math.floor(lengths())); p.push(song.slice(o, o + n)); o += n; } return p.done(); };

  it.each<[string, () => number]>([['of ten seconds', () => 10 * ANALYSIS_SR], ['of any length', () => rng() * 9 * ANALYSIS_SR], ['some of them tiny', () => (rng() < 0.7 ? rng() * 3000 : rng() * 5 * ANALYSIS_SR)], ['all in one', () => song.length]])('are those of the whole song: %s', (_, lengths) => {
    const { frames, durationS } = inParts(lengths), whole = computeFrames(song, ANALYSIS_SR);
    expect(durationS).toBe(song.length / ANALYSIS_SR); expect(frames.count).toBe(whole.count);
    for (const k of ['energy', 'bandEnergy', 'flux', 'mel', 'chroma'] as const) { expect(frames[k].length).toBe(whole[k].length); expect(frames[k].every((x, i) => Object.is(x, whole[k][i])), k).toBe(true); }
  });
  it('make the same analysis', () => {
    expect(analyzePcm(new Float32Array(0), ANALYSIS_SR, { parts: inParts(() => rng() * 20 * ANALYSIS_SR) })).toEqual(analyzePcm(song, ANALYSIS_SR));
  });
  it('are one empty frame for a song shorter than a frame, as ever', () => {
    const p = new FrameParts(ANALYSIS_SR), bit = song.slice(9000, 9900); p.push(bit); expect(p.done().frames).toEqual(computeFrames(bit, ANALYSIS_SR));
  });
});

describe('a long song', () => {
  /** Sound with a different sample at every moment. */
  const sample = (i: number) => (((i * 7919) % 20011) / 20011 - 0.5) * 0.9;
  const wav = (seconds: number) => { const pcm = new Float32Array(Math.round(seconds * ANALYSIS_SR)); for (let i = 0; i < pcm.length; i++) pcm[i] = sample(i); return encodeWav(pcm, ANALYSIS_SR).slice().buffer; };
  /** Decodes 16 bit mono; `change` may spoil a piece. */
  let decodes: number, change: (pcm: Float32Array, n: number) => Float32Array;
  beforeEach(() => {
    decodes = 0; change = (pcm) => pcm;
    vi.stubGlobal('OfflineAudioContext', class { async decodeAudioData(d: ArrayBuffer) { const s = new Int16Array(d.slice(44)), pcm = change(Float32Array.from(s, (x) => x / 32768), decodes++); return { length: pcm.length, numberOfChannels: 1, getChannelData: () => pcm }; } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const file = wav(LONG_SONG_S + 70.3);

  it('is all there, once, in parts of a minute', async () => {
    expect(await analyzeLong(file.slice(0))).toEqual({ bpm: 120, cut: true });
    expect(got.parts.map((p) => p.length / ANALYSIS_SR)).toEqual([...Array(15).fill(60), expect.closeTo(70.3, 3)]);
    let i = 0, off = 0; for (const p of got.parts) for (const x of p) off = Math.max(off, Math.abs(x - sample(i++))); expect(off).toBeLessThan(1e-4); expect(i).toBe(Math.round((LONG_SONG_S + 70.3) * ANALYSIS_SR));
  });
  it('is long from a quarter of an hour on; nothing is decoded for a shorter one, and its bytes are left for the usual way', async () => {
    for (const s of [30, 240, LONG_SONG_S - 0.01]) { const f = wav(s), before = f.byteLength; expect(await analyzeLong(f)).toBeNull(); expect(f.byteLength).toBe(before); }
    expect(decodes).toBe(0); expect(LONG_SONG_S).toBe(900);
  });
  it.each<[string, (pcm: Float32Array, n: number) => Float32Array]>([
    ['every piece is a sample late', (p, n) => (n ? p.subarray(1) : p)],
    ['one piece is a sample late', (p, n) => (n === 9 ? p.subarray(1) : p)],
    ['one piece starts a sample early', (p, n) => { if (n !== 4) return p; const q = new Float32Array(p.length + 1); q.set(p, 1); return q; }],
    ['a piece ends early', (p, n) => (n === 5 ? p.subarray(0, p.length - 4 * ANALYSIS_SR) : p)],
    ['a piece can not be decoded', (p, n) => { if (n === 12) throw new Error('no'); return p; }],
    ['nothing can be decoded', () => { throw new Error('no'); }],
  ])('goes the usual way when %s, with its bytes as they were', async (_, spoil) => {
    change = spoil; const f = file.slice(0); expect(await analyzeLong(f)).toBeNull(); expect(f.byteLength).toBe(file.byteLength);
  });
});
