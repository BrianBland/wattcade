// Per-district backdrop values. The plates are graded offline (tools/ripcord-art/hires.py); what the painter still
// mixes at runtime is the air each depth sits in and the band behind the actors.
import type { DistrictKey } from './palette';

/** The air colour each depth sits in: `far` veils the horizon, `mid` (a darker, greyer step) is the haze over the city. */
export const AIR: Record<DistrictKey, { far: string; mid: string }> = {
  bellyard: { far: '#4f857f', mid: '#14302f' },
  kennel: { far: '#3f6295', mid: '#1c2c4a' },
  market: { far: '#7b392e', mid: '#301012' },
  foundry: { far: '#904b16', mid: '#2a160a' },
  ossuary: { far: '#5c499d', mid: '#1c1538' },
  cathedral: { far: '#702765', mid: '#2a0c30' },
  daybreak: { far: '#cbbca2', mid: '#4a4c4c' },
};

/** The play band behind the actors (band.ts): how far the backdrop there mixes toward the district's dark (value
 *  and chroma drop together). The Heart, whose back wall glows behind the hero, is pulled down hardest; daybreak,
 *  the lightest key, keeps more of its dawn. A light hand everywhere (it was 0.4–0.6): the concept art stands a dark
 *  figure with a lit rim against lit, coloured air, and half a coat of black took exactly that air away. */
export const BAND: Record<DistrictKey, { a: number }> = {
  bellyard: { a: 0.28 },
  kennel: { a: 0.28 },
  market: { a: 0.3 },
  foundry: { a: 0.28 },
  ossuary: { a: 0.28 },
  cathedral: { a: 0.32 },
  daybreak: { a: 0.27 },
};
