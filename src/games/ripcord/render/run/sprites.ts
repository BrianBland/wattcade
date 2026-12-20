// RIPCORD v6 fine sprite layer (owner: Hero re-sprite; foes draw into it too). The level stays on the PX stage; the
// actors draw straight onto the renderer's full-resolution canvas at 1 CSS px per art px, after the stage is blitted,
// in the stage's own shake, roll and zoom (PixelStage.present's `over`). No extra full-screen buffer: a layer that held
// the stage upscaled cost ~20 ms a frame in blits under a 4x CPU throttle.
import type { Stage, SpriteLayer } from './types';

type G = CanvasRenderingContext2D;
type StageView = { u: number; ox: number; oy: number };

/** Fine-layer mapping for a stage view (pure): k fine px per stage px, the origin k × the stage's whole-px origin. */
export function fineView(v: StageView, k: number) {
  const u = v.u * k,
    ox = v.ox * k,
    oy = v.oy * k;
  return { u, ox, oy, toScreen: (x: number, y: number): [number, number] => [ox + x * u, oy - y * u] };
}

/** Layer size in fine px for a stage (one fine px per CSS px when k = the stage's px). */
export const fineSize = (s: Stage) => ({ k: s.px, w: s.w * s.px, h: s.h * s.px });

/** The frame's sprite layer on `g`, whose current transform maps 1 unit to 1 stage art px (present's `over`). Every
 *  draw is relative to that transform, so it carries the stage's shake, roll and zoom punch. */
export function fineLayer(g: G, s: Stage, v: StageView): SpriteLayer {
  const { k, w, h } = fineSize(s);
  const f = fineView(v, k);
  return {
    g,
    k,
    u: f.u,
    w,
    h,
    toScreen: f.toScreen,
    drawSprite(x, y, draw, opts) {
      const [sx, sy] = f.toScreen(x, y);
      const m = (opts?.margin ?? 6) * f.u;
      if (sx < -m || sx > w + m) return;
      g.save();
      g.translate(Math.round(sx) / k, Math.round(sy) / k);
      if (!opts?.coarse) g.scale(1 / k, 1 / k);
      g.imageSmoothingEnabled = false;
      draw(g);
      g.restore();
    },
  };
}
