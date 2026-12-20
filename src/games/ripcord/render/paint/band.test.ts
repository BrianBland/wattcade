import { describe, expect, it } from 'vitest';
import { BAND_H, BAND_SIDE, bandProfile, bandRuns } from './band';
import { BAND } from './values';
import { DISTRICTS } from './palette';
import type { Solid } from '../run/types';

describe('play band', () => {
  const u = 30,
    H = 240,
    W = 1200; // wide enough for the band's gentle ramps to come back down inside the view
  // camera: world (0, 0) at stage (0, 200)
  const toScreen = (x: number, y: number): [number, number] => [x * u, 200 - y * u];
  const solid = (kind: Solid['kind'], x0: number, x1: number, top: number): Solid => ({ id: 1, kind, x0, x1, top, bottom: top - 4, variant: 0 });

  it('rises BAND_H over each platform top across its width and a little past its ends', () => {
    const P = bandProfile([solid('floor', 2, 8, 0)], toScreen, W, H);
    // (the profile snaps to 2 px steps)
    const core = 200 - BAND_H * u;
    expect(Math.abs(P[5 * u] - core)).toBeLessThanOrEqual(1);
    expect(Math.abs(P[Math.round((2 - BAND_SIDE) * u) + 1] - core)).toBeLessThanOrEqual(1);
    // far from the floor there is no band
    expect(P[W - 1]).toBe(H);
  });

  it('ramps between heights instead of stepping (no box edges in mid-air)', () => {
    const P = bandProfile([solid('floor', 0, 40, 0), solid('ledge', 4, 6, 3)], toScreen, W, H);
    let worst = 0;
    for (let x = 1; x < W; x++) worst = Math.max(worst, Math.abs(P[x] - P[x - 1]));
    expect(worst).toBeLessThanOrEqual(2);
    // the ledge's band is higher than the floor's, and it comes down to the floor's away from the ledge
    expect(P[5 * u]).toBeLessThan(P[30 * u]);
    expect(Math.abs(P[30 * u] - (200 - BAND_H * u))).toBeLessThanOrEqual(1);
  });

  it('ignores walls that rise out of the view (they are not platforms)', () => {
    const P = bandProfile([solid('wall', 6, 7, 20)], toScreen, W, H);
    expect(Math.min(...P)).toBe(H);
    // but a wall top in view is something the hero runs along
    const Q = bandProfile([solid('wall', 6, 7, 2)], toScreen, W, H);
    expect(Math.min(...Q)).toBeLessThan(H);
  });

  it('packs the profile into runs that cover every banded column once', () => {
    const P = bandProfile([solid('floor', 2, 8, 0), solid('ledge', 9, 11, 2)], toScreen, W, H);
    const runs = bandRuns(P, H);
    let n = 0;
    for (const [x, w, top] of runs) {
      for (let i = x; i < x + w; i++) expect(P[i]).toBe(top);
      n += w;
    }
    expect(n).toBe(Array.from(P).filter((v) => v < H).length);
  });

  it('darkens every district, the violet cathedral hardest', () => {
    for (const d of DISTRICTS) {
      expect(BAND[d].a).toBeGreaterThan(0.25);
      expect(BAND[d].a).toBeLessThan(0.75);
      expect(BAND.cathedral.a).toBeGreaterThanOrEqual(BAND[d].a);
    }
  });
});
