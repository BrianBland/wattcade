/**
 * Triad's mixer: three band meters (low / mid / high). Each drains slowly while its band is playing (a block of that
 * band within `windowS` of now), drops a step when you miss one of its blocks and refills when you catch one. A meter
 * below `low` fades its band out of the music (the renderer passes `bandLevels` to the music FX). Pure; the sim owns
 * the state. Perfect play bottoms out near 0.7; a rider who never steers (~55 %) loses bands for minutes.
 */
import type { Block } from './track';

export type Meters = [number, number, number];
export interface MixerTune { drain: number; fill: number; miss: number; low: number; windowS: number }
export const MIXER_DEFAULTS: MixerTune = { drain: 0.035, fill: 0.09, miss: 0.06, low: 0.25, windowS: 4 };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export const freshMeters = (): Meters => [1, 1, 1];

/** Which bands are playing at `p`: a coloured block of that band within ±`windowS`. `from` = any index at or before p. */
export function activeBands(blocks: readonly Block[], from: number, p: number, windowS: number): [boolean, boolean, boolean] {
  const on: [boolean, boolean, boolean] = [false, false, false];
  let i = Math.min(from, blocks.length - 1);
  while (i > 0 && blocks[i].t > p - windowS) i--;
  for (; i < blocks.length && blocks[i].t < p + windowS; i++) {
    const b = blocks[i];
    if (b.color >= 0 && b.t > p - windowS) on[b.band ?? 1] = true;
  }
  return on;
}

/** Drain the meters of the bands that are playing. */
export function drainMeters(m: Meters, active: readonly boolean[], dt: number, tune: MixerTune): void {
  for (let b = 0; b < 3; b++) if (active[b]) m[b] = clamp01(m[b] - tune.drain * dt);
}

/** A caught block refills its band; a missed one costs it. */
export function catchBand(m: Meters, band: number | undefined, tune: MixerTune, caught = true): void {
  const b = band === 0 || band === 2 ? band : 1;
  m[b] = clamp01(m[b] + (caught ? tune.fill : -tune.miss));
}

/** Music level 0..1 for a meter: full at or above `low`, fading to silent at 40 % of `low`. */
export function bandLevel(meter: number, low: number): number {
  const lo = low * 0.4, x = clamp01((meter - lo) / Math.max(1e-6, low - lo));
  return x * x * (3 - 2 * x);
}
export const bandLevels = (m: Readonly<Meters>, low: number): Meters => [bandLevel(m[0], low), bandLevel(m[1], low), bandLevel(m[2], low)];
