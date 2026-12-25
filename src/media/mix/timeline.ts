import type { MediaOnset, MediaSection, MediaTimeline } from '../../contracts';
import { KeptMap, round3 as r3 } from '../analysis/util';
import { CURVE_HZ, type SongAnalysis } from '../types';
import { autoAt, progTime, songTime, type MixItem, type MixPlan } from './plan';

function sampleCurve(curve: number[], durationS: number, s: number): number {
  if (!curve.length || s < 0 || s > durationS) return 0;
  const x = s * CURVE_HZ, a = Math.min(curve.length - 1, Math.floor(x)), b = Math.min(curve.length - 1, a + 1), f = x - Math.floor(x);
  return curve[a] * (1 - f) + curve[b] * f;
}

/**
 * What the last build of one plan worked out, so the next build redoes only what changed since. Streamed music arrives 30 s at a
 * time, and mapping the whole queue again for every arrival froze the ride. What changed is found by comparing with the last
 * build's input, so callers need not say what they touched; with another plan it starts over.
 */
export class TimelineMemo {
  private plan?: MixPlan;
  private lists = new Map<string, KeptMap<unknown, unknown>>();
  private songs: Array<{ durationS: number; curves: number[][] }> = [];
  curves: number[][] = [];

  use(plan: MixPlan): void { if (this.plan !== plan) { this.plan = plan; this.lists.clear(); this.songs = []; this.curves = []; } }
  /** `list.map(f)`, with the results kept from the last call for `key`. */
  map<T, U>(key: string, list: readonly T[], f: (x: T) => U): readonly U[] {
    let kept = this.lists.get(key) as KeptMap<T, U> | undefined;
    if (!kept) this.lists.set(key, (kept = new KeptMap<T, U>()) as KeptMap<unknown, unknown>);
    return kept.map(list, f);
  }
  /** The span of song time over which song `k`'s curves changed since the last call, or null. */
  changed(k: number, a: SongAnalysis): [number, number] | null {
    const now = [a.intensity, ...a.bands], last = this.songs[k];
    if (!last || last.durationS !== a.durationS || now.some((c, j) => c.length !== last.curves[j].length)) {
      this.songs[k] = { durationS: a.durationS, curves: now.map((c) => c.slice()) };
      return [-Infinity, Infinity];
    }
    let i0 = Infinity, i1 = -1;
    now.forEach((c, j) => {
      const old = last.curves[j];
      for (let i = 0; i < c.length; i++) if (c[i] !== old[i]) { old[i] = c[i]; if (i < i0) i0 = i; if (i > i1) i1 = i; }
    });
    // sampleCurve blends two neighbours, and holds the last value to the end of the song
    return i1 < 0 ? null : [(i0 - 1) / CURVE_HZ, now.some((c) => i1 + 1 >= c.length) ? Infinity : (i1 + 1) / CURVE_HZ];
  }
}

/**
 * Map every song's analysis onto the program clock. Events (beats, onsets, sections…) come from the song that
 * owns that stretch of the program (the switch happens at the bass swap / crossfade midpoint); curves are
 * blended by each deck's gain, so a transition reads as a smooth handover.
 */
export function buildTimeline(plan: MixPlan, items: MixItem[], memo = new TimelineMemo()): MediaTimeline {
  memo.use(plan);
  const beats: number[] = [], downbeats: number[] = [], phrases: number[] = [];
  const onsets: MediaOnset[] = [], sections: MediaSection[] = [];
  const songs: MediaTimeline['songs'] = [];
  for (const [k, e] of plan.entries.entries()) {
    const it = items[e.index], a = it.analysis;
    const [o0, o1] = e.own;
    const map = (s: number) => progTime(e.segs, s);
    const inOwn = (p: number) => p >= o0 - 1e-6 && p < o1 - 1e-6;
    /** Each event at its program time; those outside this song's stretch are left out. */
    const put = <T, U>(dst: U[], name: string, from: readonly T[], t: (x: T) => number, at: (x: T, p: number) => U) => {
      for (const x of memo.map(`${k} ${name}`, from, (x) => { const p = map(t(x)); return inOwn(p) ? at(x, r3(p)) : null; })) if (x !== null) dst.push(x);
    };
    for (const [name, dst] of [['beats', beats], ['downbeats', downbeats], ['phrases', phrases]] as const) put(dst, name, a[name], (t) => t, (_, p) => p);
    put(onsets, 'onsets', a.onsets, (o) => o.t, (o, p) => ({ ...o, t: p }));
    for (const s of a.sections) {
      const p0 = Math.max(o0, map(s.t0)), p1 = Math.min(o1, map(s.t1));
      if (p1 - p0 > 0.5) sections.push({ ...s, t0: r3(p0), t1: r3(p1) });
    }
    songs.push({
      t0: r3(o0), t1: r3(o1), id: it.id, title: it.title, artist: it.artist, bpm: a.bpm, key: a.key.camelot,
      palette: it.palette ?? [], ...(it.credit ? { credit: it.credit } : {}),
    });
  }
  // song boundaries are phrase starts too
  for (const s of songs.slice(1)) phrases.push(s.t0);
  const durationS = r3(plan.durationS);
  const n = Math.max(1, Math.ceil(durationS * CURVE_HZ));
  const fresh = !memo.curves.length;
  if (fresh) memo.curves = [0, 1, 2, 3].map(() => new Array<number>(n));
  const [intensity, ...bands] = memo.curves;
  const blend = (k: number) => {
    const p = k / CURVE_HZ;
    let w = 0, iv = 0; const bv = [0, 0, 0];
    for (const e of plan.entries) {
      if (p < e.startP || p > e.endP) continue;
      const g = Math.max(0, autoAt(e.gain, p)); if (g <= 0) continue;
      const a = items[e.index].analysis, s = songTime(e.segs, p);
      iv += g * sampleCurve(a.intensity, a.durationS, s);
      for (let b = 0; b < 3; b++) bv[b] += g * sampleCurve(a.bands[b], a.durationS, s);
      w += g;
    }
    intensity[k] = w > 0 ? r3(iv / w) : 0;
    for (let b = 0; b < 3; b++) bands[b][k] = w > 0 ? r3(bv[b] / w) : 0;
  };
  if (fresh) for (let k = 0; k < n; k++) blend(k);
  for (const [i, e] of plan.entries.entries()) {
    const span = memo.changed(i, items[e.index].analysis); if (!span || fresh) continue;
    const p0 = Math.max(e.startP, progTime(e.segs, span[0])), p1 = Math.min(e.endP, progTime(e.segs, span[1]));
    for (let k = Math.max(0, Math.floor(p0 * CURVE_HZ) - 1); k < Math.min(n, p1 * CURVE_HZ + 2); k++) blend(k); // a sample more on both sides, for rounding
  }
  // sorted, and events closer than 60 ms (the same beat seen from both decks at a handover) merged into one
  const uniq = (xs: number[]) => xs.sort((x, y) => x - y).filter((t, i, a) => i + 1 >= a.length || a[i + 1] - t >= 0.06);
  return {
    durationS, hz: CURVE_HZ, intensity: intensity.slice(), bands: [bands[0].slice(), bands[1].slice(), bands[2].slice()], // the memo's own stay as they are
    beats: uniq(beats), downbeats: uniq(downbeats), phrases: uniq(phrases),
    onsets: onsets.sort((x, y) => x.t - y.t || x.band - y.band), sections: sections.sort((x, y) => x.t0 - y.t0), songs,
    confidence: items.every((i) => i.analysis.confidence === 'full') ? 'full' : 'metadata',
  };
}
