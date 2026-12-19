// RIPCORD v3 Rite: light in the painter's one pixel style. Every glow the rite draws (a strike's foot, the kneel, a
// hound, the moon's halo, a heavy contact, the Storm's sky) is the painter's pool (`paint/light.ts`): three flat bands
// whose seams are a 1–2 px ordered-dither fringe and whose rim dissolves into dither, baked at its final pixel size
// and blitted 1:1. Never a smooth gradient or a flat disc, and the same recipe as the district's lamps, so the stage
// has one kind of light. This module only caches them at Rite's sizes.
import { fadeV, poolCanvas } from '../paint/light';
import { hasCanvas, releaseCanvas, type Canvas } from './pix';

/** Flat bands in a pool and its brightest band's alpha (drawn 'lighter', strength set by globalAlpha). */
const BANDS = 3;
const PEAK = 1;
const MAX_CACHED = 32;
const pools = new Map<string, Canvas>();

function cached(key: string, make: () => Canvas): Canvas | null {
  const hit = pools.get(key);
  if (hit) {
    pools.delete(key);
    pools.set(key, hit);
    return hit;
  }
  if (!hasCanvas()) return null;
  const cv = make();
  pools.set(key, cv);
  while (pools.size > MAX_CACHED) {
    const k = pools.keys().next().value as string;
    releaseCanvas(pools.get(k));
    pools.delete(k);
  }
  return cv;
}

/** A light pool of radius `R` art px (round it to a step of 4 so the cache stays small), centred on (R, R·ry);
 *  `ry` squashes it (ground light). */
export function lightPool(col: string, R: number, ry = 1): Canvas | null {
  return cached(`${col}|${R}|${ry}`, () => poolCanvas({ rx: R, ry: Math.max(1, R * ry), c: col, n: BANDS, a: PEAK }));
}

/** A band of light W × H fading from `top` alpha at its top edge to `foot` at its foot, in the painter's flat fringed
 *  steps (`fadeV`): the Storm's lit sky (bright above), the lit underside of the cloud bank (bright below). */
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

export function releasePools() {
  for (const c of pools.values()) releaseCanvas(c);
  pools.clear();
}
