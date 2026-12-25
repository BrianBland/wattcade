import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeRng } from '../../core/rng';
import type { MediaOnset } from '../../contracts';
import { footeNovelty, structureFromBeats, type BeatFeature } from '../analysis/structure';
import { KeptMap, percentile } from '../analysis/util';
import { planMix, type MixItem } from '../mix/plan';
import { buildTimeline, TimelineMemo } from '../mix/timeline';
import { rhythmConfidence } from '../online/freeze';
import { estimatedAnalysis, mergeWindow } from '../online/rolling';
import { CURVE_HZ, type SongAnalysis } from '../types';

/**
 * A streamed mix is analysed on the main thread, 30 s at a time, while the rider rides. These hold the two halves of that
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

  it('a kept map, through random cuts and insertions, asking again only near them', () => {
    const rng = makeRng(6), near = (xs: readonly number[]) => (x: number, i: number) => `${xs[i - 2]} ${xs[i - 1]} ${x} ${xs[i + 1]} ${xs[i + 2]}`;
    const kept = new KeptMap<number, string>(2); let list = Array.from({ length: 200 }, () => Math.floor(rng() * 5)), asked = 0, changed = 0;
    for (let n = 0; n < 300; n++) {
      const f = near(list); asked = 0;
      expect(kept.map(list, (x, i) => { asked++; return f(x, i); })).toEqual(list.map(f));
      if (n) expect(asked).toBeLessThanOrEqual(changed + 4);
      const at = Math.floor(rng() * (list.length + 1)), gone = Math.floor(rng() * 6), fresh = Array.from({ length: Math.floor(rng() * 6) }, () => Math.floor(rng() * 5));
      list = [...list.slice(0, at), ...fresh, ...list.slice(at + gone)]; changed = fresh.length;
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

  it('merging and the timeline, with windows landing late, out of order, silent or without a beat', () => {
    const rng = makeRng(11);
    for (const durations of [[330.0325], [95, 200.5, 14, 61.25]]) for (const mode of ['crossfade', 'continuous'] as const) {
      const items = durations.map((d, i) => song(`s${i}`, d)), plan = planMix(items, mode), memo = new TimelineMemo();
      const lists = items.map(() => ({ onsets: [] as MediaOnset[], done: 0 }));
      const landing = durations.flatMap((d, i) => Array.from({ length: Math.ceil(d / 30) }, (_, k) => ({ i, t0: k * 30, t1: Math.min(d, k * 30 + 30) }))).map((w) => ({ w, at: rng() })).sort((a, b) => a.at - b.at);
      const plainOnsets = (old: MediaOnset[], fresh: MediaOnset[], t0: number, t1: number) => {
        const inside = (o: MediaOnset) => o.t >= t0 - 1e-6 && o.t < t1 - 1e-6; return [...old.filter((o) => !inside(o)), ...fresh.filter(inside)].sort((x, y) => x.t - y.t);
      };
      for (const { w: { i, t0, t1 } } of landing) {
        const from = Math.max(0, t0 - 2), { analysis, feats } = window30(rng, Math.min(durations[i], t1 + 2) - from, rng() < 0.2 ? 'silent' : rng() < 0.3 ? 'loose' : 'music');
        lists[i].onsets = plainOnsets(lists[i].onsets, analysis.onsets.map((o) => ({ ...o, t: o.t + from })), t0, t1);
        mergeWindow(items[i].analysis, analysis, from, t0, t1, rng() < 0.9 ? feats : undefined);
        expect(items[i].analysis.onsets).toEqual(lists[i].onsets);
        const kept = buildTimeline(plan, items, memo);
        expect(kept).toEqual(buildTimeline(plan, items));
        kept.intensity.fill(9); kept.bands[1].fill(9); kept.beats.length = 0; kept.onsets.length = 0; // a consumer may write into its timeline
      }
      expect(buildTimeline(plan, items).onsets.length).toBeGreaterThan(100);
    }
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

  it('a window that lands maps only its own events, however long the queue already is', () => {
    const landing = (minutes: number) => {
      const rng = makeRng(4), items = [song('a', minutes * 60), song('b', minutes * 60)], plan = planMix(items, 'crossfade'), memo = new TimelineMemo(); let reads = 0;
      for (let t = 0; t < minutes * 60 - 30; t += 30) for (const it of items) { const w = window30(rng, 30); mergeWindow(it.analysis, w.analysis, t, t, t + 30); }
      buildTimeline(plan, items, memo);
      // every event and every curve sample that is worked out asks the deck's program map or its gain
      plan.entries.forEach((e) => { for (const key of ['segs', 'gain'] as const) { const v = e[key]; Object.defineProperty(e, key, { get: () => { reads++; return v; } }); } });
      const w = window30(rng, 30); mergeWindow(items[1].analysis, w.analysis, minutes * 60 - 30, minutes * 60 - 30, minutes * 60);
      const events = w.analysis.beats.length + w.analysis.downbeats.length + w.analysis.phrases.length + w.analysis.onsets.length;
      buildTimeline(plan, items, memo); return { reads, events };
    };
    const short = landing(5), long = landing(40);
    expect(short.reads).toBeGreaterThan(300); // 30 s of curve at 10 Hz, at least
    expect(long.reads).toBeLessThan(short.reads + 4 * Math.abs(long.events - short.events) + 50);
  });
});
