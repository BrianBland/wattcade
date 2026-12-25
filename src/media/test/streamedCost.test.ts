import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeRng } from '../../core/rng';
import type { MediaOnset } from '../../contracts';
import { footeNovelty, structureFromBeats, type BeatFeature } from '../analysis/structure';
import { percentile } from '../analysis/util';
import { autoAt, planMix, progTime, songTime, type MixItem } from '../mix/plan';
import { buildTimeline } from '../mix/timeline';
import { freezeMerge, rhythmConfidence } from '../online/freeze';
import { estimatedAnalysis, mergeWindow, RollingQueue } from '../online/rolling';
import { scoreAnalysis } from '../synth/truth';
import { synthScores } from '../synth/queue';
import { CURVE_HZ, type SongAnalysis } from '../types';

/**
 * A streamed mix is put together on the main thread, 30 s at a time, while the rider rides. These hold the two halves of that
 * together: the answer is what the plain way gives, to the last digit, and the work follows the music, not its square.
 */
afterEach(() => vi.restoreAllMocks());
const calls = (name: 'sqrt' | 'max', task: () => unknown) => { const spy = vi.spyOn(Math, name); task(); const n = spy.mock.calls.length; spy.mockRestore(); return n; };

/** A made-up 30 s window: a beat grid with a hole now and then, hits, curves and per-beat features. `kind` 'silent' has none of it. */
function window30(rng: () => number, seconds: number, kind: 'music' | 'silent' | 'loose' = 'music') {
  const a: SongAnalysis = estimatedAnalysis(seconds), beats: number[] = [], bpm = 100 + Math.floor(rng() * 60);
  if (kind !== 'silent') for (let t = rng() * 0.4; t < seconds; t += (60 / bpm) * (kind === 'loose' ? 0.5 + rng() * 2 : rng() < 0.03 ? 3 : 1)) beats.push(Math.round(t * 1000) / 1000);
  const onsets: MediaOnset[] = beats.flatMap((t) => (rng() < 0.7 ? [{ t, s: rng(), band: 0 as const }, { t: t + 0.11, s: rng(), band: 2 as const }] : []));
  const curve = () => a.intensity.map(() => (kind === 'silent' ? 0 : Math.round(rng() * 1000) / 1000));
  const feats: BeatFeature[] = beats.map((t) => ({ t, low: rng(), energy: rng() * 3 - (rng() < 0.02 ? 8 : 0), loud: rng() * 30, act: rng(),
    timbre: Float32Array.from({ length: 12 }, () => rng() - 0.5), chroma: Float32Array.from({ length: 12 }, rng) }));
  return { analysis: { ...a, bpm: beats.length ? bpm : 0, beats, downbeats: beats.filter((_, i) => i % 4 === 0), phrases: beats.filter((_, i) => i % 32 === 0), onsets, intensity: curve(), bands: [curve(), curve(), curve()] as SongAnalysis['bands'] }, feats };
}
const song = (id: string, durationS: number): MixItem => ({ id, title: id, artist: '', analysis: estimatedAnalysis(durationS) });

describe('the answer is the plain one', () => {
  it('percentile, for any mix of repeats, zeros of both signs, infinities and NaN', () => {
    const plain = (xs: ArrayLike<number>, p: number) => {
      const a = Array.from(xs).filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return 0;
      const i = Math.min(a.length - 1, Math.max(0, (a.length - 1) * p)), lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo);
    };
    const rng = makeRng(5), odd = [0, -0, NaN, Infinity, -Infinity, 1e-310, -7, 7, 7];
    for (let n = 0; n < 400; n++) {
      const xs = Array.from({ length: Math.floor(rng() * 40) }, () => (rng() < 0.4 ? odd[Math.floor(rng() * odd.length)] : (rng() - 0.5) * 10));
      for (const list of [xs, Float32Array.from(xs)]) for (const p of [0, 0.02, 0.5, 0.95, 1]) expect(Object.is(percentile(list, p), plain(list, p))).toBe(true);
    }
  });

  it('novelty, against the whole bar-to-bar table', () => {
    const cosine = (a: number[], b: number[]) => { let s = 0, na = 0, nb = 0; a.forEach((x, i) => { s += x * b[i]; na += x * x; nb += b[i] * b[i]; }); return s / (Math.sqrt(na * nb) || 1); };
    const plain = (feats: number[][]) => {
      const S = feats.map((a) => feats.map((b) => cosine(a, b))), n = feats.length;
      return Array.from({ length: n + 1 }, (_, i) => {
        let s = 0;
        if (i > 0 && i < n) for (let u = -4; u < 4; u++) for (let v = -4; v < 4; v++) if (S[i + u]?.[i + v] !== undefined)
          s += ((u < 0) === (v < 0) ? 1 : -1) * Math.exp(-0.5 * (((u + 0.5) / 4) ** 2 + ((v + 0.5) / 4) ** 2) * 2) * S[i + u][i + v];
        return Math.max(0, s);
      });
    };
    const rng = makeRng(8);
    for (const bars of [1, 2, 7, 8, 9, 60]) {
      const feats = Array.from({ length: bars }, (_, i) => Array.from({ length: 24 }, () => (i % 11 === 3 ? 0 : rng() - 0.5)));
      expect(footeNovelty(feats)).toEqual(plain(feats));
    }
  });

  it('rhythm confidence, from only the beats of its window', () => {
    const rng = makeRng(3), a = { ...estimatedAnalysis(600), bpm: 120, beats: Array.from({ length: 1200 }, (_, i) => i * 0.5 + (i % 300 < 60 ? rng() * 0.2 : 0)) };
    const seen = new Set<number>();
    for (let t = 0; t < 600; t += 30) {
      const own = a.beats.filter((b) => b >= t && b < t + 30), v = rhythmConfidence(a, t, t + 30); seen.add(v);
      expect(v).toBe(rhythmConfidence({ ...a, beats: own }, t, t + 30));
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  /** Streamed songs of these lengths, all their music there, with a beat at the very start and end too. */
  const streamed = (durations: number[], rng = makeRng(11)) => durations.map((d, i) => {
    const it = song(`s${i}`, d); for (let t = 0; t < d; t += 30) { const from = Math.max(0, t - 2), w = window30(rng, Math.min(d, t + 32) - from, rng() < 0.2 ? 'silent' : 'music'); mergeWindow(it.analysis, w.analysis, from, t, Math.min(d, t + 30)); }
    it.analysis.beats.push(0, d - 1e-7, d); it.analysis.beats.sort((a, b) => a - b); return it;
  });

  it('the timeline, with every event searched for and every curve blended a sample at a time', () => {
    const r3 = (x: number) => Math.round(x * 1000) / 1000;
    const queues = { // whole seconds, half milliseconds, songs of a few seconds; and full songs beat-matched, where the rate changes
      crossfade: streamed([130, 95.0005, 100.0325, 14, 61.25]), continuous: streamed([120.0005, 90.1234567, 3]),
      automix: synthScores({ style: 'mixed', songs: 4, seed: 1 }).map((s, i) => ({ id: `${i}`, title: '', artist: '', analysis: scoreAnalysis(s) })),
    };
    for (const mode of ['crossfade', 'continuous', 'automix'] as const) {
      const items = queues[mode], plan = planMix(items, mode), tl = buildTimeline(plan, items);
      if (mode === 'automix') expect(plan.entries.some((e) => e.segs.length > 1)).toBe(true);
      const mapped = <T>(list: (a: SongAnalysis) => T[], t: (x: T) => number) => plan.entries.flatMap((e) => list(items[e.index].analysis).map((x) => ({ x, p: progTime(e.segs, t(x)) })).filter(({ p }) => p >= e.own[0] - 1e-6 && p < e.own[1] - 1e-6));
      expect(tl.onsets).toEqual(mapped((a) => a.onsets, (o) => o.t).map(({ x, p }) => ({ ...x, t: r3(p) })).sort((a, b) => a.t - b.t || a.band - b.band));
      expect(tl.beats).toEqual(mapped((a) => a.beats, (t) => t).map(({ p }) => r3(p)).sort((a, b) => a - b).filter((t, i, all) => i + 1 >= all.length || all[i + 1] - t >= 0.06));
      const at = (c: number[], d: number, s: number) => { if (s < 0 || s > d) return 0; const x = s * CURVE_HZ, a = Math.min(c.length - 1, Math.floor(x)), f = x - Math.floor(x); return c[a] * (1 - f) + c[Math.min(c.length - 1, a + 1)] * f; };
      [tl.intensity, ...tl.bands].forEach((curve, c) => expect(curve).toEqual(curve.map((_, k) => {
        const p = k / CURVE_HZ; let w = 0, v = 0;
        for (const e of plan.entries) { const g = Math.max(0, autoAt(e.gain, p)), a = items[e.index].analysis; if (p < e.startP || p > e.endP || g <= 0) continue; v += g * at([a.intensity, ...a.bands][c], a.durationS, songTime(e.segs, p)); w += g; }
        return w > 0 ? r3(v / w) : 0;
      })));
    }
  });

  it('built only from the frozen point on, the timeline merges to the same: at the ends, around handovers, on an event and anywhere', () => {
    for (const mode of ['crossfade', 'continuous'] as const) {
      const items = streamed([95.0005, 100.0325, 14, 61.25]), plan = planMix(items, mode), tl = buildTimeline(plan, items), rng = makeRng(13);
      for (const h of [0, 0.05, 3, ...plan.entries.flatMap((e) => [...e.own, e.endP]), ...tl.beats.slice(20, 23), ...Array.from({ length: 12 }, () => rng() * tl.durationS)].map((t) => Math.min(t, tl.durationS)))
        expect(JSON.stringify(freezeMerge(tl, buildTimeline(plan, items, h), h))).toBe(JSON.stringify(freezeMerge(tl, tl, h)));
    }
  });

  it('nothing is kept between arrivals: whatever was edited in place counts from the next one on', () => {
    const rng = makeRng(12), items = [song('a', 240), song('b', 240)], q = new RollingQueue(items, 'crossfade', 60, async () => { throw new Error('not asked'); });
    const land = (i: number, k: number) => { const w = window30(rng, 32); q.seed(i, [{ startS: k * 30, endS: k * 30 + 30, bufferStartS: Math.max(0, k * 30 - 2), analysis: w.analysis, beats: w.feats }]); };
    for (let k = 0; k < 7; k++) { land(0, k); land(1, k); }
    const a = items[1].analysis, o = a.onsets[40], old = { ...o }; o.s = 0.123; a.intensity[600] = 0.987; q.timeline.onsets.forEach((x) => { x.s = -1; }); q.timeline.intensity.fill(-1);
    land(0, 7);
    const fresh = buildTimeline(q.plan, items), h = q.timeline.frozenUntilS ?? 0;
    expect(q.timeline.onsets.filter((x) => x.t >= h)).toEqual(fresh.onsets.filter((x) => x.t >= h)); expect(q.timeline.intensity.slice(Math.ceil(h * CURVE_HZ))).toEqual(fresh.intensity.slice(Math.ceil(h * CURVE_HZ)));
    expect(fresh.onsets.some((x) => x.s === 0.123)).toBe(true); expect(fresh.intensity).toContain(0.987); expect(old.s).not.toBe(0.123); expect(h).toBeLessThan(10);
  });
});

describe('the work follows the music', () => {
  const beatsOf = (n: number) => { const rng = makeRng(2); return Array.from({ length: n }, (_, i): BeatFeature => ({ t: i * 0.5, low: i % 4 ? 0.1 : 1, energy: 1, loud: 10 + rng(), act: rng(),
    timbre: Float32Array.from({ length: 12 }, rng), chroma: Float32Array.from({ length: 12 }, rng) })); };

  it('a mix four times as long takes about four times as many comparisons to structure', () => {
    const work = (n: number) => calls('sqrt', () => structureFromBeats(beatsOf(n), [], CURVE_HZ, n / 2));
    const short = work(400);
    expect(short).toBeGreaterThan(400);
    expect(work(1600)).toBeLessThan(short * 4.5);
  });

  it('an event is placed in the queue in a few steps, not a search', () => {
    const rng = makeRng(4), items = [song('a', 300.25), song('b', 300)], plan = planMix(items, 'crossfade'); let reads = 0;
    for (const it of items) for (let t = 0; t < 300; t += 30) mergeWindow(it.analysis, window30(rng, 30).analysis, t, t, t + 30);
    for (const e of plan.entries) e.segs = e.segs.map((g) => new Proxy(g, { get: (o, k) => { reads++; return Reflect.get(o, k); } }));
    const { intensity } = buildTimeline(plan, items), whole = reads, events = items.reduce((n, { analysis: a }) => n + a.beats.length + a.downbeats.length + a.phrases.length + a.onsets.length, 0);
    expect(events).toBeGreaterThan(1500); expect(whole).toBeLessThan((events + intensity.length) * 40); // a search takes 60 looks of ten reads each
    buildTimeline(plan, items, 540); expect(reads - whole).toBeLessThan(whole / 3); // and those the rider has passed are not placed again
  });
});
