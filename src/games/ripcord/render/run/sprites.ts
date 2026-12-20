// RIPCORD v6 fine sprite layer (owner: Hero re-sprite; foes draw into it too). The level stays on the PX stage; the
// actors draw here at 1 CSS px per art px. Each frame: begin() blits the finished back stage into the layer at ×k
// nearest-neighbour, the actors draw over it in the same camera (`drawSprite`), the painter's front draws over them
// through a ×k transform, and present() shows the layer in the stage's place (`StageLayers.top`).
import type { Stage, SpriteLayer } from './types';
import { FINE_SPRITES } from './tune';

type G = CanvasRenderingContext2D;
type StageView = { u: number; ox: number; oy: number };

/** Whether this session draws sprites on the fine layer: the tune flag, or `?fine=1` / `globalThis.__ripcordFine`. */
export function fineOn(): boolean {
  const gl = globalThis as { __ripcordFine?: boolean; location?: { search?: string } };
  if (typeof gl.__ripcordFine === 'boolean') return gl.__ripcordFine;
  const q = gl.location?.search ?? '';
  if (/[?&]fine=1\b/.test(q)) return true;
  if (/[?&]fine=0\b/.test(q)) return false;
  return FINE_SPRITES;
}

/** Fine-layer mapping for a stage view (pure): k fine px per stage px, the origin k × the stage's whole-px origin. */
export function fineView(v: StageView, k: number) {
  const u = v.u * k,
    ox = v.ox * k,
    oy = v.oy * k;
  return { u, ox, oy, toScreen: (x: number, y: number): [number, number] => [ox + x * u, oy - y * u] };
}

/** Layer size in fine px for a stage (one fine px per CSS px when k = the stage's px). */
export const fineSize = (s: Stage) => ({ k: s.px, w: s.w * s.px, h: s.h * s.px });

export interface FineLayer {
  readonly canvas: HTMLCanvasElement;
  /** Size the layer to the stage, blit the stage's back pass into it and return the frame's sprite API. */
  begin(stage: HTMLCanvasElement, s: Stage, v: StageView): SpriteLayer;
  dispose(): void;
}

export function createFineLayer(): FineLayer {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  return {
    canvas,
    begin(stageCanvas, s, v) {
      const { k, w, h } = fineSize(s);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'copy';
      g.imageSmoothingEnabled = false;
      // (copy: the stage's transparent sky stays transparent, so the hi-res plates show under the layer)
      g.drawImage(stageCanvas, 0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
      const f = fineView(v, k);
      const layer: SpriteLayer = {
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
          const c = opts?.coarse ? k : 1;
          g.setTransform(c, 0, 0, c, Math.round(sx), Math.round(sy));
          g.imageSmoothingEnabled = false;
          draw(g);
          g.restore();
        },
      };
      return layer;
    },
    dispose() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

/** Run `draw` on the layer through a ×k transform (stage-px code: the painter's front, the death iris, gore). */
export function coarse(layer: SpriteLayer, draw: (g: G) => void) {
  const g = layer.g;
  g.save();
  g.setTransform(layer.k, 0, 0, layer.k, 0, 0);
  g.imageSmoothingEnabled = false;
  draw(g);
  g.restore();
}
