// The play band (iter-3 review #1: "violet on a violet cathedral, only the blade separates"): the backdrop directly
// behind the actor tier, from ~2 u over the platform tops down, is darkened and desaturated before the level is
// drawn, so the hero (ivory hood, crimson lining, gold rim) and the foes read as light and colour on dark. The sky,
// the dead god and the plates above the band keep their glow. The band's top follows the platforms as a profile
// that ramps (never steps) between heights, and it fades up in three flat levels with checker seams (pixel art,
// never a smooth fade). It covers only backdrop: the level, its props and lights draw on top.
import type { Solid, Stage } from '../run/types';
import { BAND } from './values';
import type { DistrictKey } from './palette';
import { ditherPattern, type G } from './kit';

/** Height of the band's core over a platform top, the fade above it and the reach past each end (units). */
export const BAND_H = 2.1;
export const BAND_FADE = 0.9;
export const BAND_SIDE = 0.6;
/** Steepest the band's top may rise or fall: art px per art px (a ledge's band ramps down into the gap). */
export const BAND_SLOPE = 1.25;

/** Pure: the band's core top per stage column (art px; `h` = no band in that column). Each solid in view raises
 *  the band to BAND_H over its top across its width plus BAND_SIDE, then the profile is slope-limited both ways so
 *  a higher ledge's band ramps down to the floor's instead of stepping. Walls and pillars that rise out of the top
 *  of the view are walls, not platforms: they cover their own columns and raise nothing. */
export function bandProfile(solids: readonly Solid[], toScreen: (x: number, y: number) => [number, number], w: number, h: number): Float32Array {
  const P = new Float32Array(w).fill(h);
  for (const b of solids) {
    const top = Math.max(b.top, b.topR ?? b.top);
    const [x0, yTop] = toScreen(b.x0 - BAND_SIDE, top + BAND_H);
    const [x1, yRaw] = toScreen(b.x1 + BAND_SIDE, top);
    if ((b.kind === 'wall' || b.kind === 'pillar') && yRaw < 0) continue;
    const X0 = Math.max(0, Math.round(x0)),
      X1 = Math.min(w, Math.round(x1));
    for (let x = X0; x < X1; x++) if (yTop < P[x]) P[x] = yTop;
  }
  for (let x = 1; x < w; x++) P[x] = Math.min(P[x], P[x - 1] + BAND_SLOPE);
  for (let x = w - 2; x >= 0; x--) P[x] = Math.min(P[x], P[x + 1] + BAND_SLOPE);
  // whole pixels in 2 px steps, so a ramp packs into runs of a few columns (fewer fills)
  for (let x = 0; x < w; x++) P[x] = Math.round(P[x] / 2) * 2;
  return P;
}

/** Pure: the band as runs of columns with one core top: [x, width, top] (art px), for the mask's fills. */
export function bandRuns(P: Float32Array, h: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let x = 0; x < P.length; ) {
    const top = P[x];
    let e = x + 1;
    while (e < P.length && P[e] === top) e++;
    if (top < h) out.push([x, e - x, top]);
    x = e;
  }
  return out;
}

export class PlayBand {
  /** Darken what is already on the stage (the backdrop) under the band of `solids`: three stacked levels of the
   *  district's dark (the fade's two upper steps and the core), each a flat fill with a 2-row checker seam on top.
   *  Mixing toward a near-neutral dark pulls value and chroma down together. Each level is one path of whole-pixel
   *  rects (no anti-aliasing), so the band costs six fills a frame and never reads the stage back. */
  /** The profile drawn last (stage px per column) and how much a light inside the band keeps (see `dim`). */
  private P: Float32Array | null = null;
  private keep = 1;

  draw(g: G, s: Stage, district: DistrictKey, dark: string, solids: readonly Solid[], toScreen: (x: number, y: number) => [number, number], u: number) {
    this.P = null;
    const B = BAND[district];
    if (!B || !solids.length) return;
    const P = bandProfile(solids, toScreen, s.w, s.h);
    const runs = bandRuns(P, s.h);
    if (!runs.length) return;
    this.P = P;
    this.keep = 1 - B.a * 0.7;
    // per-level alpha so three levels stack to the core strength: 1 - (1 - a)^3 = B.a
    const a = 1 - Math.cbrt(1 - B.a);
    const fade = Math.max(3, Math.round(BAND_FADE * u));
    g.save();
    g.globalAlpha = a;
    const seam = ditherPattern(g, dark, 8);
    for (const st of [fade, Math.round(fade / 2), 0]) {
      g.fillStyle = dark;
      for (const [x, w, top] of runs) {
        const y = Math.max(0, top - st);
        g.fillRect(x, y + 2, w, s.h - y - 2);
      }
      g.fillStyle = seam;
      for (const [x, w, top] of runs) g.fillRect(x, Math.max(0, top - st), w, 2);
    }
    g.restore();
  }

  /** How much of its strength a light at stage (x, y) keeps: lights whose source sits inside the band (candles on a
   *  platform, a lamp behind the hero) are dimmed with the band so they don't relight what it darkened. */
  dim(x: number, y: number): number {
    const P = this.P;
    if (!P) return 1;
    const c = P[Math.max(0, Math.min(P.length - 1, Math.round(x)))];
    return y >= c ? this.keep : 1;
  }

  dispose() {
    this.P = null;
  }
}
