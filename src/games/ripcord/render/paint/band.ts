// The play band (iter-3 review #1: "violet on a violet cathedral, only the blade separates"): the backdrop directly
// behind the actor tier, from ~2 u over the platform tops down, is darkened and desaturated before the level is
// drawn, so the hero (ivory hood, crimson lining, gold rim) and the foes read as light and colour on dark. The sky,
// the dead god and the plates above the band keep their glow. The band's top follows the platforms as a profile
// that ramps (never steps) between heights, and it fades up in six flat levels with ordered-dither seams (pixel
// art, never a smooth fade, never a checker). It covers only backdrop: the level, its props and lights draw on top.
import type { Solid, Stage } from '../run/types';
import { BAND } from './values';
import type { DistrictKey } from './palette';
import { type G } from './kit';
import { fadeFill } from './light';
import { strip } from './hires';

/** Height of the band's core over a platform top, the fade above it and the reach past each end (units). */
export const BAND_H = 2.1;
export const BAND_FADE = 3;
export const BAND_SIDE = 0.6;
/** Steepest the band's top may rise or fall: art px per art px (a ledge's band ramps down into the gap). */
export const BAND_SLOPE = 0.35;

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
  /** Darken what is already on the stage (the backdrop) under the band of `solids`: a flat core of the district's
   *  dark and a stepped fade above it (light.ts fadeFill, a cached pattern). Mixing toward a near-neutral dark pulls
   *  value and chroma down together. Two whole-pixel fills per run, and it never reads the stage back. */
  /** The profile drawn last (stage px per column) and how much a light inside the band keeps (see `dim`). */
  private P: Float32Array | null = null;
  private keep = 1;

  /** `smooth`: over the full-resolution plates (the stage is transparent there) the fade is a smooth translucent
   *  strip instead of dithered steps, which would read as a checker over the crisp city. Returns whether it drew. */
  draw(g: G, s: Stage, district: DistrictKey, dark: string, solids: readonly Solid[], toScreen: (x: number, y: number) => [number, number], u: number, smooth = false): boolean {
    this.P = null;
    const B = BAND[district];
    if (!B || !solids.length) return false;
    const P = bandProfile(solids, toScreen, s.w, s.h);
    const runs = bandRuns(P, s.h);
    if (!runs.length) return false;
    this.P = P;
    this.keep = 1 - B.a * 0.7;
    // the core is one flat fill; above it the fade rises in six flat levels whose seams interleave in an ordered
    // (Bayer) dither, so the band's edge over the sky reads as haze, not as stepped rings
    const fade = Math.max(4, Math.round(BAND_FADE * u));
    const stops: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [1, B.a],
    ];
    g.save();
    g.globalAlpha = B.a;
    g.fillStyle = dark;
    for (const [x, w, top] of runs) g.fillRect(x, top, w, s.h - top);
    g.globalAlpha = 1;
    if (smooth) {
      const st = strip(dark, 0, B.a);
      g.imageSmoothingEnabled = true;
      for (const [x, w, top] of runs) g.drawImage(st, x, top - fade, w, fade);
    } else for (const [x, w, top] of runs) fadeFill(g, dark, stops, x, top - fade, w, fade, 6);
    g.restore();
    return true;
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
