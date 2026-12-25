// RIPCORD v3 Rite: light in the painter's one pixel style. Every glow the rite draws (a strike's foot, the kneel, a
// hound, the moon's halo, a heavy contact, the Volt's sky) is the painter's pool (`paint/light.ts`): three flat bands
// whose seams are a 1–2 px ordered-dither fringe and whose rim dissolves into dither, baked at its final pixel size
// and blitted 1:1. Never a smooth gradient or a flat disc, and the same recipe as the district's lamps, so the stage
// has one kind of light. This module only caches them at Rite's sizes.
import { CanvasCache, type Canvas } from '../paint/kit';
import { fadeV, poolCanvas } from '../paint/light';
import { hasCanvas } from './pix';

/** Flat bands in a pool and its brightest band's alpha (drawn 'lighter', strength set by globalAlpha). */
const BANDS = 3;
const PEAK = 1;
const pools = new CanvasCache(32);
const cached = (key: string, make: () => Canvas): Canvas | null => pools.get(key) ?? (hasCanvas() ? pools.set(key, make()) : null);

/** A light pool of radius `R` art px (round it to a step of 4 so the cache stays small), centred on (R, R). */
export function lightPool(col: string, R: number): Canvas | null {
  return cached(`${col}|${R}`, () => poolCanvas({ rx: R, ry: R, c: col, n: BANDS, a: PEAK }));
}

/** A band of light W × H fading from `top` alpha at its top edge to `foot` at its foot, in the painter's flat fringed
 *  steps (`fadeV`): the Volt's lit sky (bright above), the lit underside of the cloud bank (bright below). */
export function lightField(col: string, W: number, H: number, top: number, foot = 0): Canvas | null {
  if (W < 1 || H < 1) return null;
  const a = Math.round(top * 20) / 20,
    b = Math.round(foot * 20) / 20;
  return cached(`field|${col}|${W}|${H}|${a}|${b}`, () =>
    fadeV(W, H, col, [
      [0, a],
      [1, b],
    ], Math.min(4, Math.max(2, Math.round(H / 8)))),
  );
}

export const releasePools = () => pools.clear();
