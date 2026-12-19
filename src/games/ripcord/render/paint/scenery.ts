// Which plates, silhouettes and weather a district wears. Pure data and lookups (no DOM).
import type { PlateSet } from './art';
import { LOOKS, districtOf, type DistrictKey, type Look } from './palette';

export type NearStyle = 'arcade' | 'rails' | 'stalls' | 'forge' | 'bones' | 'organ' | 'spires';

export type Scene = {
  key: string;
  district: DistrictKey;
  look: Look;
  set: PlateSet;
  near: NearStyle;
  /** Parallax factors (x) of far, mid and near layers; the level is 1, the foreground > 1. */
  par: { far: number; mid: number; near: number; fore: number };
};

const BASE: Record<DistrictKey, { set: PlateSet; near: NearStyle }> = {
  bellyard: { set: 'bellyard', near: 'spires' },
  kennel: { set: 'train', near: 'rails' },
  market: { set: 'market', near: 'stalls' },
  foundry: { set: 'foundry', near: 'forge' },
  ossuary: { set: 'ferry', near: 'bones' },
  cathedral: { set: 'cathedral', near: 'organ' },
  rooftops: { set: 'rooftops', near: 'spires' },
  daybreak: { set: 'rooftops', near: 'spires' },
};
/** Stage themes with their own plates inside any district. */
const THEMED: Partial<Record<string, { set: PlateSet; near: NearStyle }>> = {
  rooftops: { set: 'rooftops', near: 'spires' },
  kennel: { set: 'train', near: 'rails' },
  counterweight: { set: 'train', near: 'rails' },
  ferry: { set: 'ferry', near: 'bones' },
  mirror: { set: 'ferry', near: 'bones' },
  organ: { set: 'cathedral', near: 'organ' },
  choir: { set: 'cathedral', near: 'organ' },
  nave: { set: 'cathedral', near: 'organ' },
};

const cache = new Map<string, Scene>();
/** The scene for a chunk's district string (or the stage's district name) and the stage theme. */
export function sceneOf(district: string | undefined, theme?: string): Scene {
  const key = (district ?? '') + '|' + (theme ?? '');
  let s = cache.get(key);
  if (!s) {
    const d = districtOf(district, theme);
    const t = theme ? THEMED[theme] : undefined;
    const b = t ?? BASE[d];
    const indoor = !LOOKS[d].outdoor;
    s = {
      key: d + ':' + b.set,
      district: d,
      look: LOOKS[d],
      set: b.set,
      near: b.near,
      par: indoor
        ? { far: 0.08, mid: 0.28, near: 0.6, fore: 1.55 }
        : { far: 0.025, mid: 0.24, near: 0.55, fore: 1.6 },
    };
    cache.set(key, s);
  }
  return s;
}
