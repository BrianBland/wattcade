// The bridge from the world to the 2D overlays (owner: Run). The finishers and spell effects still draw in the
// layout's design units with screen fractions for x (effects.ts `Track`); this maps fraction space onto the world
// camera with one uniform scale, so a fraction-space point lands where the world has that sim x, and gives them a
// Track whose floor is the tier nearest the hero there. Pure maths; the renderer applies the transform.
import type { Track } from '../effects';
import type { CamView } from './camera';
import type { DirFrame } from './director';
import { standable } from './place';
import { topAt } from './physics';
import { U, worldX } from './tune';

export type OverlayLayout = { x: number; y: number; scale: number; W: number };
/** Design x' = a·x + b and y' = a·y for the overlay pass, and the Track (in pre-transform units). */
export type OverlayMap = { a: number; b: number; track: Track };

export function overlayMap(frame: Pick<DirFrame, 'camera' | 'drift' | 'hero' | 'level'>, travel: number, view: CamView, l: OverlayLayout): OverlayMap {
  const cam = frame.camera;
  const a = (U * cam.zoom) / (l.scale * l.W);
  const b = (view.w / 2 + (worldX(travel, 0) + frame.drift - cam.x) * cam.zoom - l.x) / l.scale;
  const memo = new Map<number, number>();
  const level = frame.level as Parameters<typeof standable>[0];
  const floor = (f: number) => {
    const key = Math.round(f * 200);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const wx = worldX(travel, key / 200) + frame.drift;
    let y = frame.hero.y;
    const list = standable(level, wx);
    if (list.length) {
      let best = topAt(list[0], wx);
      for (const s of list) if (Math.abs(topAt(s, wx) - frame.hero.y) < Math.abs(best - frame.hero.y)) best = topAt(s, wx);
      y = best;
    }
    const cssY = view.bottom / 2 + (cam.y - y) * cam.zoom;
    const v = (cssY - l.y) / l.scale / a;
    memo.set(key, v);
    return v;
  };
  // top 311 makes the overlays' own size factor 1: the transform already scales them to the world.
  return { a, b, track: { floor, solid: floor, jump: () => 0, top: 311 } };
}
