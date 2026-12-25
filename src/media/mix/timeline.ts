import type { MediaOnset, MediaSection, MediaTimeline } from '../../contracts';
import { round3 as r3 } from '../analysis/util';
import { CURVE_HZ } from '../types';
import { autoAt, progTime, songTime, type MixItem, type MixPlan } from './plan';

function sampleCurve(curve: number[], durationS: number, s: number): number {
  if (!curve.length || s < 0 || s > durationS) return 0;
  const x = s * CURVE_HZ, a = Math.min(curve.length - 1, Math.floor(x)), b = Math.min(curve.length - 1, a + 1), f = x - Math.floor(x);
  return curve[a] * (1 - f) + curve[b] * f;
}

/** More than rounding can move a time by, and far less than the millisecond that events are rounded to. */
const NEAR_S = 1e-7;

/**
 * Map every song's analysis onto the program clock. Events (beats, onsets, sections…) come from the song that
 * owns that stretch of the program (the switch happens at the bass swap / crossfade midpoint); curves are
 * blended by each deck's gain, so a transition reads as a smooth handover.
 * Events and curves before `from` may be left out, for a caller that already has them (freezeMerge keeps the frozen ones).
 */
export function buildTimeline(plan: MixPlan, items: MixItem[], from = 0): MediaTimeline {
  const beats: number[] = [], downbeats: number[] = [], phrases: number[] = [];
  const onsets: MediaOnset[] = [], sections: MediaSection[] = [];
  const songs: MediaTimeline['songs'] = [];
  for (const e of plan.entries) {
    const it = items[e.index], a = it.analysis;
    const [o0, o1] = e.own;
    const map = (s: number) => progTime(e.segs, s);
    const inOwn = (p: number) => p >= o0 - 1e-6 && p < o1 - 1e-6;
    /**
     * An event's program time to the millisecond, or null outside this song's stretch. progTime searches in 60 steps, which for
     * the tens of thousands of events of a long mix froze the ride. A song played at one rate, as streamed ones are, has a direct
     * answer: it stands when the song passes `s` within NEAR_S of it and nothing changes over that span. If not, progTime is asked.
     */
    const early = songTime(e.segs, from) - 1; // a second to spare
    const at = (s: number) => {
      if (s < early) return null;
      const g = e.segs[0], q = g.p0 + (s - g.s0) / g.r0, a = q - NEAR_S, b = q + NEAR_S;
      const sure = songTime(e.segs, a) < s && songTime(e.segs, b) >= s && Object.is(r3(a), r3(b)) && inOwn(a) === inOwn(b);
      const p = sure ? q : map(s); return inOwn(p) ? r3(p) : null;
    };
    const put = (dst: number[], ts: number[]) => { for (const t of ts) { const p = at(t); if (p !== null) dst.push(p); } };
    put(beats, a.beats); put(downbeats, a.downbeats); put(phrases, a.phrases);
    for (const o of a.onsets) { const t = at(o.t); if (t !== null) onsets.push({ ...o, t }); }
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
  const intensity: number[] = new Array(n), bands: [number[], number[], number[]] = [new Array(n), new Array(n), new Array(n)];
  const w = new Float64Array(n), iv = new Float64Array(n), bv = [0, 1, 2].map(() => new Float64Array(n)); // gains, and curves times gain, added up
  for (const e of plan.entries) {
    const a = items[e.index].analysis;
    for (let k = Math.max(0, Math.floor(Math.max(e.startP, from) * CURVE_HZ)); k < n && k / CURVE_HZ <= e.endP; k++) {
      const p = k / CURVE_HZ; if (p < e.startP) continue;
      const g = Math.max(0, autoAt(e.gain, p)); if (g <= 0) continue;
      const s = songTime(e.segs, p);
      iv[k] += g * sampleCurve(a.intensity, a.durationS, s);
      for (let b = 0; b < 3; b++) bv[b][k] += g * sampleCurve(a.bands[b], a.durationS, s);
      w[k] += g;
    }
  }
  for (let k = 0; k < n; k++) {
    intensity[k] = w[k] > 0 ? r3(iv[k] / w[k]) : 0;
    for (let b = 0; b < 3; b++) bands[b][k] = w[k] > 0 ? r3(bv[b][k] / w[k]) : 0;
  }
  // sorted, and events closer than 60 ms (the same beat seen from both decks at a handover) merged into one
  const uniq = (xs: number[]) => xs.sort((x, y) => x - y).filter((t, i, a) => i + 1 >= a.length || a[i + 1] - t >= 0.06);
  return {
    durationS, hz: CURVE_HZ, intensity, bands,
    beats: uniq(beats), downbeats: uniq(downbeats), phrases: uniq(phrases),
    onsets: onsets.sort((x, y) => x.t - y.t || x.band - y.band), sections: sections.sort((x, y) => x.t0 - y.t0), songs,
    confidence: items.every((i) => i.analysis.confidence === 'full') ? 'full' : 'metadata',
  };
}
