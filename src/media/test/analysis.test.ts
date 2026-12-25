import { describe, expect, it } from 'vitest';
import { analyzePcm } from '../analysis/analyze';
import { label } from '../analysis/structure';
import { renderScore } from '../synth/render';
import { makeScore, type SynthStyle } from '../synth/score';
import { scoreAnalysis } from '../synth/truth';
import { ANALYSIS_SR } from '../types';
import { matchEvents } from '../online/drift';

/** F-measure of estimated vs reference event times within ±tol. */
const fMeasure = (est: number[], ref: number[], tol?: number) => matchEvents(est, ref, tol).f;
const camelotNum = (c: string) => Number(c.slice(0, -1));

describe('analysis vs synth ground truth', () => {
  const cases: Array<[SynthStyle, number]> = [['edm', 1], ['rock', 1], ['ambient', 2]];
  for (const [style, seed] of cases) {
    it(`${style} #${seed}: tempo, beats, bars, key, sections`, () => {
      const s = makeScore(style, seed), truth = scoreAnalysis(s);
      const a = analyzePcm(renderScore(s, ANALYSIS_SR), ANALYSIS_SR);
      expect(Math.abs(a.bpm - truth.bpm)).toBeLessThan(1);
      expect(fMeasure(a.beats, truth.beats)).toBeGreaterThan(0.95);
      expect(fMeasure(a.downbeats, truth.downbeats)).toBeGreaterThan(0.9);
      // same key, its relative, or a Camelot neighbour (all mix-compatible)
      const d = Math.abs(camelotNum(a.key.camelot) - camelotNum(truth.key.camelot)) % 12;
      expect(Math.min(d, 12 - d)).toBeLessThanOrEqual(1);
      // every true boundary has an estimated one within a bar, with the same label
      const bar = 240 / s.bpm;
      for (const ts of truth.sections.slice(1)) {
        const m = a.sections.find((x) => Math.abs(x.t0 - ts.t0) <= bar * 1.05);
        expect(m, `boundary ${ts.kind}@${ts.t0}`).toBeDefined();
        expect(m!.kind).toBe(ts.kind);
      }
      expect(a.sections.length).toBe(truth.sections.length);
      // curves cover the song and stay in range
      expect(a.intensity.length).toBe(Math.max(1, Math.round(a.durationS * 10)));
      expect(Math.max(...a.intensity)).toBeLessThanOrEqual(1);
      expect(Math.min(...a.intensity)).toBeGreaterThanOrEqual(0);
      // the low band sees the kicks and bass notes
      const kicks = [...new Set(truth.onsets.filter((o) => o.band === 0).map((o) => o.t))]; // kick + bass can share a time
      const lows = a.onsets.filter((o) => o.band === 0).map((o) => o.t);
      expect(fMeasure(lows, kicks, 0.05)).toBeGreaterThan(0.9); // was ~0.7 before LOW_ONSET_FLOOR dropped bass / pad flux
      expect(atob(a.spec.data).length).toBe(Math.ceil(a.durationS * a.spec.hz) * a.spec.bands);
    }, 30_000); // renders and fully analyses a 2-3 min synth song: ~2.5 s locally, can pass 5 s on a busy CI runner
  }

  it('is deterministic', () => {
    const s = makeScore('edm', 4, { short: true }), pcm = renderScore(s, ANALYSIS_SR).subarray(0, ANALYSIS_SR * 20);
    expect(JSON.stringify(analyzePcm(pcm, ANALYSIS_SR))).toBe(JSON.stringify(analyzePcm(pcm, ANALYSIS_SR)));
  }, 30_000); // two analyses of 20 s of synth song

  it('copes with silence and very short clips', () => {
    const a = analyzePcm(new Float32Array(ANALYSIS_SR * 3), ANALYSIS_SR);
    expect(a.durationS).toBeCloseTo(3, 1);
    expect(a.sections.length).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(a.bpm)).toBe(true);
    const b = analyzePcm(new Float32Array(1000), ANALYSIS_SR);
    expect(b.sections.length).toBe(1);
  });
});

describe('section labels', () => {
  const curve = (levels: Array<[number, number]>) => levels.flatMap(([v, s]) => new Array(s * 10).fill(v));
  it('a chorus only a little louder than its verse is still the drop', () => {
    const c = curve([[0.4, 10], [0.76, 20], [0.91, 10], [0.2, 10], [0.93, 10], [0.1, 10]]);
    const spans = [[0, 10], [10, 30], [30, 40], [40, 50], [50, 60], [60, 70]].map(([t0, t1]) => ({ t0, t1 }));
    expect(label(spans, c, 10).map((s) => s.kind)).toEqual(['intro', 'verse', 'drop', 'break', 'drop', 'outro']);
  });
});
