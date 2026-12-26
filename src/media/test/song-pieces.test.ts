// A queue with a long song in it, played from pieces: every moment of every song sounds once and in its place, as when each song is decoded whole.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { planMix, songTime, type MixItem } from '../mix/plan';
import { MixEngine } from '../player/engine';
import { playsInPieces, SongPieces } from '../player/songPieces';
import { ANALYSIS_VERSION, type QueueMode, type SongAnalysis } from '../types';

const HZ = 1000, RATE = 44100, SONG = 10_000_000; // sound at a thousand samples a second; every sample says which song it is of, and where
/** A WAV whose sample i is `song * SONG + i` (32 bit). */
function wav(song: number, seconds: number): ArrayBuffer {
  const n = Math.round(seconds * HZ), out = new ArrayBuffer(44 + n * 4), v = new DataView(out), text = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, HZ, true); v.setUint32(28, HZ * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true); text(36, 'data'); v.setUint32(40, n * 4, true);
  const s = new Int32Array(out, 44); for (let i = 0; i < n; i++) s[i] = song * SONG + i;
  return out;
}
interface Buf { song: number; fromS: number; duration: number }
interface Source { buffer: Buf | null; begin: [number, number]; stops: number[]; [k: string]: unknown }
function analysis(durationS: number, bpm: number, cut: boolean): SongAnalysis {
  const beat = 60 / bpm, beats = Array.from({ length: Math.floor(durationS / beat) }, (_, i) => i * beat), every = (n: number) => beats.filter((_, i) => i % n === 0), curve = new Array(Math.ceil(durationS * 10)).fill(0.5);
  return { v: ANALYSIS_VERSION, durationS, bpm, beats, downbeats: every(4), phrases: every(32), onsets: [], intensity: curve, bands: [curve, curve, curve], key: { name: 'A minor', camelot: '8A', confidence: 1 }, spec: { hz: 1, bands: 1, data: '' }, confidence: 'full',
    sections: [{ t0: 0, t1: 64 * beat, kind: 'intro', energy: 0.3 }, { t0: 64 * beat, t1: durationS - 64 * beat, kind: 'verse', energy: 0.6 }, { t0: durationS - 64 * beat, t1: durationS, kind: 'outro', energy: 0.3 }], ...(cut ? { cut: true as const } : {}) };
}

const LONG = 1800.7, SONGS = [{ s: 200, bpm: 120 }, { s: LONG, bpm: 126 }, { s: 180, bpm: 122 }];
let ctx: ReturnType<typeof fakeAudioContext>, engine: MixEngine, decoded: Buf[], sources: Source[], reads: string[], spoil: (b: Buf) => Buf;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { engine?.dispose(); vi.useRealTimers(); });

function setup(mode: QueueMode = 'continuous', songs = SONGS) {
  const files = songs.map((x, i) => wav(i, x.s)), items: MixItem[] = songs.map((x, i) => ({ id: `${i}`, title: '', artist: '', analysis: analysis(x.s, x.bpm, x.s > 900) }));
  decoded = []; reads = []; spoil = (b) => b; ctx = fakeAudioContext(); ctx.sampleRate = RATE; sources = [];
  const source = ctx.createBufferSource;
  ctx.createBufferSource = vi.fn(() => { const s: Source = { ...source(), playbackRate: ctx.createGain().gain, buffer: null, begin: [0, 0], stops: [], start: vi.fn((when: number, offset: number) => { s.begin = [when, offset]; }), stop: vi.fn((t?: number) => { s.stops.push(t ?? ctx.currentTime); }) }; sources.push(s); return s; }) as never;
  ctx.decodeAudioData = vi.fn(async (data?: ArrayBuffer) => {
    const first = new DataView(data!).getInt32(44, true), n = (data!.byteLength - 44) / 4, b = spoil({ song: Math.floor(first / SONG), fromS: (first % SONG) / HZ, duration: n / HZ }); decoded.push(b);
    return { ...b, numberOfChannels: 1, length: Math.round(b.duration * RATE), getChannelData: () => Float32Array.from({ length: Math.round(Math.min(5, b.duration) * RATE) }, (_, i) => Math.sin(b.fromS * RATE + i)) };
  }) as never;
  const plan = planMix(items, mode), load = async (id: string) => { reads.push(id); return files[+id].slice(0); };
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => { throw new Error('pieces only'); } });
  const pieces = new SongPieces(plan, items, ctx as unknown as AudioContext, load); engine.load(plan, pieces); engine.preload();
  return { plan, items, pieces };
}
/** Rides on for so many seconds; the page looks after the music once in `every`. States on the way. */
async function ride(seconds: number, every = 1) { const states = new Set<string>(); for (let t = 0; t < seconds; t += every) { ctx.currentTime += every; await vi.advanceTimersByTimeAsync(100); states.add(engine.getState()); } return [...states]; }
const start = async () => { await vi.advanceTimersByTimeAsync(50); await engine.start(0); };
/** What was handed to the audio clock: which song, from which of its moments, from when to when. */
const played = () => sources.map(({ buffer, begin: [when, offset], stops }) => ({ b: buffer!, when, offset, stops })).map(({ b, when, offset, stops }) => ({ song: b.song, when, songS: b.fromS + offset, until: Math.min(...stops), endS: b.fromS + b.duration, whole: b.fromS === 0 && b.duration > 900 }));
/** From context time `a` to `b`, every song of the plan sounds where it should, once. `p0`: the program time at context time 0. */
function complete(plan: ReturnType<typeof planMix>, a: number, b: number, p0: number) {
  const all = played();
  for (const s of all) { const e = plan.entries[s.song]; expect(s.songS).toBeCloseTo(songTime(e.segs, s.when + p0), 5); expect(songTime(e.segs, s.until + p0)).toBeLessThan(s.endS + 0.001); }
  for (const e of plan.entries) { const when = all.filter((s) => s.song === e.index).map((s) => s.when); expect(when).toEqual([...when].sort((x, y) => x - y)); } // a song's volume is set with the first piece handed over
  for (let t = a; t < b; t += 0.25) for (const e of plan.entries) {
    const p = t + p0; if (p < e.startP + 0.01 || p > e.endP - 0.01) continue;
    const now = all.filter((s) => s.song === e.index && s.when <= t && t < s.until); if (now.length !== 1) throw new Error(`song ${e.index} sounds ${now.length} times at ${p.toFixed(2)} s`);
  }
}

it('is only for songs of half an hour or more that were analysed in parts', () => {
  const plays = (s: number, cut: boolean) => playsInPieces(analysis(s, 120, cut));
  expect([plays(1800, true), plays(1799, true), plays(3600, false)]).toEqual([true, false, false]);
});

describe('a queue with a long song', () => {
  it.each(['continuous', 'crossfade', 'automix'] as const)('sounds in full, %s', async (mode) => {
    const { plan, pieces } = setup(mode); if (mode === 'automix') expect(plan.transitions.map((t) => t.kind)).toContain('beatmix');
    let most = 0; const evict = pieces.evict.bind(pieces); pieces.evict = (p) => { most = Math.max(most, pieces.debug().pieces); evict(p); };
    await start(); expect(await ride(plan.durationS - 2)).toEqual(['playing']);
    complete(plan, 0.1, plan.durationS - 2, -0.1);
    expect(decoded.filter((b) => b.song === 1 && b.duration > 125)).toEqual([]); // never whole
    expect(decoded.filter((b) => b.song !== 1).map((b) => b.duration)).toEqual([200, 180]); // the others as ever
    expect(most).toBeLessThanOrEqual(6); expect(reads).toEqual(['0', '1', '2']); // and the disk is asked once for each
  });
  it('needs one piece to begin, and has three minutes ready when the page falls asleep', async () => {
    const { plan } = setup('continuous', [SONGS[1]]); await vi.advanceTimersByTimeAsync(50); expect(decoded.length).toBe(3); // the opening, what it is compared with, and the first minute
    await start(); expect(engine.getState()).toBe('playing');
    await ride(20); const now = ctx.currentTime; ctx.currentTime += 150; // nobody looks after the music
    complete(plan, 0.1, now + 150, -0.1);
    expect(await ride(400)).toEqual(['playing']); complete(plan, 0.1, ctx.currentTime, -0.1); // and goes on when it wakes up
  });
  it('falls silent when the page sleeps for longer than that, and goes on where today\'s player would be when it wakes up', async () => {
    setup('continuous', [SONGS[1]]); await start(); await ride(20);
    const asleep = ctx.currentTime, end = Math.max(...played().map((s) => s.until)); expect(end - asleep).toBeGreaterThan(180); ctx.currentTime += 400;
    const had = played().length; await ride(3); expect(engine.getState()).toBe('playing'); expect(ctx.currentTime - 0.1 - engine.positionS()!).toBeLessThan(2);
    expect(await ride(200)).toEqual(['playing']); const after = played().slice(had); expect(after.length).toBeGreaterThan(5);
    for (const [i, s] of after.entries()) if (i) { expect(s.when).toBeCloseTo(after[i - 1].until, 5); expect(s.songS - after[i - 1].songS).toBeCloseTo(s.when - after[i - 1].when, 5); } // without a gap
  });
  it('goes on where it was paused, and from the top after a Restart', async () => {
    const { plan, pieces } = setup('continuous', [SONGS[1]]); await start(); await ride(100);
    engine.pause(); const at = engine.positionS()!, had = played().length; ctx.currentTime += 500; await vi.advanceTimersByTimeAsync(100);
    engine.resume(); await vi.advanceTimersByTimeAsync(0); expect(engine.getState()).toBe('playing');
    const next = played()[had]; expect(next.songS).toBeCloseTo(at, 5); expect(await ride(200)).toEqual(['playing']);
    const before = played().length; engine.stop(); engine.load(plan, pieces); engine.preload(); await start(); expect(engine.getState()).toBe('playing');
    expect(played()[before]).toMatchObject({ whole: false }); expect(played()[before].songS).toBeCloseTo(0, 5); expect(await ride(300)).toEqual(['playing']);
  });
  it('tries a piece again that can not be decoded, and nobody hears it', async () => {
    const { plan } = setup('continuous', [SONGS[1]]); let left = 2; spoil = (b) => { if (b.fromS > 300 && left) { left--; throw new Error('not now'); } return b; };
    await start(); expect(await ride(900)).toEqual(['playing']); expect(left).toBe(0);
    complete(plan, 0.1, 900, -0.1); expect(played().some((s) => s.whole)).toBe(false);
  });
  it('decodes the song whole when a piece never can be, and nobody hears it', async () => {
    const { plan } = setup('continuous', [SONGS[1]]); spoil = (b) => { if (b.fromS > 300) throw new Error('never'); return b; };
    await start(); expect(await ride(990)).toEqual(['playing']); complete(plan, 0.1, 990, -0.1);
    expect(decoded.filter((b) => b.duration > 900).length).toBe(1); expect(played().filter((s) => s.whole).length).toBeGreaterThan(5);
  });
  it('holds the music and the ride when nothing is left, and goes on from there', async () => {
    const { plan } = setup('continuous', [SONGS[1]]); let stuck = true; spoil = (b) => { if (stuck && (b.fromS > 300 || b.duration > 900)) throw new Error('not now'); return b; };
    await start(); expect(await ride(500)).toEqual(['playing', 'buffering']); const at = engine.positionS()!; expect(at).toBeGreaterThan(300);
    await ride(50); expect(engine.positionS()).toBe(at); stuck = false; const had = played().length; await ride(40); expect(engine.getState()).toBe('playing');
    expect(played()[had].songS).toBeCloseTo(at, 5); expect(plan.durationS).toBeCloseTo(LONG);
  });
  it('is decoded whole when its opening does not sound like the file\'s at this player\'s rate', async () => {
    const { plan } = setup('continuous', [SONGS[1]]); spoil = (b) => (b.fromS > 0 ? { ...b, fromS: b.fromS + 0.001 } : b);
    await start(); expect(await ride(300)).toEqual(['playing']); expect(played().every((s) => s.whole)).toBe(true); complete(plan, 0.1, 300, -0.1);
    expect(decoded.length).toBe(3);
  });
});
