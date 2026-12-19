// RIPCORD photosensitivity guard: the pure model on luma sequences shaped like the real failures (a one-frame whiteout,
// a lightning strobe, the Afterimage's ink drain and flood), with a positive baseline that ordinary play passes
// untouched. The real-frame check over the review moments is `scripts/check-ripcord-flash.mjs` (headless Chromium).
import { describe, expect, it } from 'vitest';
import { GUARD, guardModel, guardStep, meanLuma } from '../render/guard';

/** Present a luma sequence at `fps` through the guard: the presented luma per frame and the blend used. */
function run(seq: number[], fps = 30) {
  const m = guardModel();
  const shown: number[] = [];
  const blend: number[] = [];
  seq.forEach((raw, i) => {
    const a = guardStep(m, raw, i / fps);
    blend.push(a);
    shown.push(m.last);
  });
  return { shown, blend, held: m.held };
}
/** The worst frame-to-frame change (relative, floored) and the most flashes in any one second of a presented trace. */
function judge(shown: number[], fps = 30) {
  let worst = 0;
  for (let i = 1; i < shown.length; i++) worst = Math.max(worst, Math.abs(shown[i] - shown[i - 1]) / Math.max(shown[i - 1], GUARD.floor));
  // count swings independently of the guard: a move of `swing` from the running extreme against the last direction
  const swings: number[] = [];
  let dir = 0,
    ext = shown[0];
  shown.forEach((L, i) => {
    const s = GUARD.swing * Math.max(Math.min(ext, L), GUARD.floor);
    if (dir > 0 && L > ext) ext = L;
    else if (dir < 0 && L < ext) ext = L;
    else if (dir >= 0 && ext - L >= s) (swings.push(i / fps), (dir = -1), (ext = L));
    else if (dir <= 0 && L - ext >= s) (swings.push(i / fps), (dir = 1), (ext = L));
  });
  let flashes = 0;
  for (const t of swings) flashes = Math.max(flashes, swings.filter((u) => u >= t && u < t + 1).length / 2);
  return { worst, flashes };
}

describe('RIPCORD photosensitivity guard', () => {
  it('leaves ordinary play alone (positive baseline: camera drift, small hits, torch flicker)', () => {
    const seq = Array.from({ length: 300 }, (_, i) => 0.22 + 0.03 * Math.sin(i / 40) + 0.006 * Math.sin(i * 1.7));
    const r = run(seq);
    expect(r.held).toBe(0);
    expect(r.shown).toEqual(seq);
  });

  it('turns a one-frame whiteout into at most a quarter step, and comes straight back', () => {
    // 1300 s r083 in the iter-3 review: mean luma 0.18 → 0.5 for one frame on a brute hit
    const seq = [...Array(10).fill(0.18), 0.5, ...Array(10).fill(0.18)];
    const r = run(seq);
    expect(Math.max(...r.shown)).toBeLessThanOrEqual(0.18 * (1 + GUARD.step) + 1e-9);
    expect(r.shown[12]).toBeCloseTo(0.18, 6);
    expect(judge(r.shown).worst).toBeLessThanOrEqual(GUARD.step + 1e-9);
    expect(judge(seq).worst).toBeGreaterThan(1); // (the raw trace really was a whiteout)
  });

  it('caps a lightning strobe at three flashes a second', () => {
    // a 10 Hz sky flicker: one bright frame in three
    const seq = Array.from({ length: 90 }, (_, i) => (i % 3 === 0 ? 0.3 : 0.2));
    expect(judge(seq).flashes).toBeGreaterThan(GUARD.flashes); // the raw strobe breaks the rule
    const r = run(seq);
    const j = judge(r.shown);
    expect(j.flashes).toBeLessThanOrEqual(GUARD.flashes);
    expect(j.worst).toBeLessThanOrEqual(GUARD.step + 1e-9);
    expect(r.held).toBeGreaterThan(0);
  });

  it('slows the ink drain and the colour flood to a quarter a frame, at 30 and at 60 fps', () => {
    for (const fps of [30, 60]) {
      const n = fps * 2;
      // the world drains to ink in one frame, holds, then floods back in two
      const seq = Array.from({ length: n }, (_, i) => (i < fps * 0.3 ? 0.24 : i < fps * 1.2 ? 0.05 : i < fps * 1.2 + 2 ? 0.15 : 0.24));
      const r = run(seq, fps);
      const j = judge(r.shown, fps);
      expect(j.worst).toBeLessThanOrEqual(GUARD.step + 1e-9);
      expect(j.flashes).toBeLessThanOrEqual(GUARD.flashes);
      // and still gets there: dark in the hold, back to full colour soon after the flood
      expect(r.shown[Math.round(fps * 1.1)]).toBeLessThan(0.08);
      expect(r.shown[n - 1]).toBeCloseTo(0.24, 2);
    }
  });

  it('judges near-black changes against the floor (an ink-dark stage may still move)', () => {
    const seq = [0.02, 0.032, 0.044, 0.032, 0.02];
    expect(run(seq).held).toBe(0);
  });

  it('measures Rec. 709 luma of sRGB bytes', () => {
    expect(meanLuma([255, 255, 255, 255, 0, 0, 0, 255])).toBeCloseTo(0.5, 6);
    expect(meanLuma([0, 255, 0, 255])).toBeCloseTo(0.7152, 4);
  });
});
