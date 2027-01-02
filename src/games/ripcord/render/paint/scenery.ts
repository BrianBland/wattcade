// Which plates, silhouettes and weather a district wears. Pure data and lookups (no DOM).
// v4: the district alone picks the look (a stage's theme only shapes Run's level grammar), so every district keeps
// one identity: the Bell yard no longer paints a violet cathedral for its procession stage.
import type { PlateSet } from './art';
import { LOOKS, districtOf, type DistrictKey, type Look } from './palette';

export type Scene = {
  key: string;
  district: DistrictKey;
  look: Look;
  set: PlateSet;
  /** Parallax factors (x) of the sky, the distant skyline, the city and the structures in front of it; the level is 1.
   *  (The dead god drifts by hires.ts godPlace, between the first two.) */
  par: { far: number; line: number; mid: number; near: number };
};

const SET: Record<DistrictKey, PlateSet> = {
  bellyard: 'roofs',
  kennel: 'maglev',
  market: 'market',
  foundry: 'foundry',
  ossuary: 'scrapyard',
  cathedral: 'heart',
  daybreak: 'roofs',
};

const cache = new Map<string, Scene>();
/** The scene for a district name (the sim's stage district, a chunk grammar or a painter key); `theme` is only a
 *  fallback when the name says nothing (the world harness passes a grammar). */
export function sceneOf(district: string | undefined, theme?: string): Scene {
  const key = (district ?? '') + '|' + (theme ?? '');
  let s = cache.get(key);
  if (!s) {
    const d = districtOf(district, theme);
    const set = SET[d];
    const indoor = !LOOKS[d].outdoor;
    s = {
      key: d + ':' + set,
      district: d,
      look: LOOKS[d],
      set,
      par: indoor ? { far: 0.012, line: 0.09, mid: 0.26, near: 0.6 } : { far: 0.006, line: 0.08, mid: 0.24, near: 0.55 },
    };
    cache.set(key, s);
  }
  return s;
}
