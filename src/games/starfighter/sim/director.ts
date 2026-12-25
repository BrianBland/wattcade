import type { MediaTimeline, SectionKind } from '../../../contracts';
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export function after(xs: readonly number[], t: number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) { const m = (lo + hi) >>> 1; if (xs[m] <= t + 1e-6) lo = m + 1; else hi = m; }
  return lo;
}
/** Freeze the next eight seconds of section cues; revisions never move an announced change. */
export function createDirector(timeline?: MediaTimeline) {
  let kind: SectionKind = timeline?.sections[0]?.kind ?? 'verse';
  const announced = new Map<number, SectionKind>();
  let lastBoundary = -1, lastBeat = -1, lastPhrase = -1, lastDownbeat = -1, lastHit = -1, lastEighth = -1, barT = -99;
  return {
    step(p: number) {
      for (const section of timeline?.sections ?? []) {
        if (section.t0 > p && section.t0 <= p + 8 && section.t0 > lastBoundary && !announced.has(section.t0)) announced.set(section.t0, section.kind);
      }
      for (const [t, k] of [...announced].sort((a, b) => a[0] - b[0])) {
        if (t <= p) { kind = k; lastBoundary = t; announced.delete(t); }
      }
      const beats = timeline?.beats ?? [], phrases = timeline?.phrases ?? [];
      const bi = after(beats, p) - 1, pi = after(phrases, p) - 1;
      const bt = bi >= 0 ? beats[bi] : Math.floor(p / 0.6) * 0.6;
      const pt = pi >= 0 ? phrases[pi] : Math.floor(p / 16) * 16;
      const beat = bt > lastBeat + 1e-6, phrase = pt > lastPhrase + 1e-6;
      if (beat) lastBeat = bt; if (phrase) lastPhrase = pt;
      const downbeats = timeline?.downbeats ?? [], di = after(downbeats, p) - 1;
      const downbeat = di >= 0 && downbeats[di] > lastDownbeat + 1e-6;
      if (downbeat) lastDownbeat = downbeats[di];
      if (di >= 0) barT = downbeats[di]; else if (!downbeats.length) barT = Math.floor(p / 2.4) * 2.4;
      // Eighth-note grid from the local beat length (fallback grid without analysis).
      const beatLen = bi >= 0 && beats[bi + 1] !== undefined ? beats[bi + 1] - beats[bi] : 0.6;
      const eighthKey = Math.floor(bt / beatLen * 2 + 1e-6) + Math.floor((p - bt) / (beatLen / 2) + 1e-6);
      const eighth = eighthKey !== lastEighth; lastEighth = eighthKey;
      const onsets = timeline?.onsets ?? []; let lo = 0, hi = onsets.length;
      while (lo < hi) { const m = (lo + hi) >>> 1; if (onsets[m].t <= p) lo = m + 1; else hi = m; }
      const onset = onsets[lo - 1];
      const hit = !!onset && onset.t > lastHit + 1e-6 && p - onset.t < 0.1;
      if (onset) lastHit = Math.max(lastHit, onset.t);
      const upcoming = [...announced].sort((a, b) => a[0] - b[0])[0];
      const k = Math.min(Math.max(0, Math.floor(p * (timeline?.hz ?? 10))), (timeline?.intensity.length ?? 1) - 1);
      const intensity = clamp(timeline?.intensity[k] ?? 0.5, 0, 1);
      const song = timeline?.songs.find(s => s.t0 <= p && s.t1 > p);
      return { kind, intensity, beat, downbeat, hit, phrase, eighth, beatPulse: Math.exp(-Math.max(0, p - bt) * 7), barPulse: Math.exp(-Math.max(0, p - barT) * 3),
        song: song?.title ?? 'Deep space transmission', upcoming: upcoming ? { at: upcoming[0], kind: upcoming[1] } : null };
    },
  };
}
