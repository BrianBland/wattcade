// The pixel stage: the world is drawn into a low-resolution buffer (`px` screen pixels per art pixel), with the camera
// snapped to whole art pixels so static art never shimmers, then scaled up nearest-neighbour; the HUD draws crisp on
// top at full resolution. Run owns the renderer and creates one stage; Paint, Blade and Bestiary draw into `g`.
// The buffer is transparent where the sky shows: present() draws the painter's full-resolution backdrop (`under`)
// first, in the same shake, roll and zoom, then the stage over it.
import type { Camera, Stage } from '../run/types';

/** Art-pixel size of the stage for a CSS-pixel surface. The HUD inset is kept in CSS px (the stage covers it too,
 *  so backgrounds run full-bleed; foreground layout stays above `insetBottom`). */
export function stageSize(cssW: number, cssH: number, px: number, insetBottom = 0): Stage {
  const p = Math.max(1, Math.min(6, Math.round(px) || 3));
  return {
    w: Math.max(16, Math.ceil(cssW / p)),
    h: Math.max(16, Math.ceil(cssH / p)),
    px: p,
    insetBottom: Math.max(0, insetBottom),
  };
}

export type View = {
  /** Art pixels per world unit. */
  u: number;
  /** Art-pixel x of world x = 0 and y of world y = 0, whole numbers (the snapped camera). */
  ox: number;
  oy: number;
  /** Art-pixel centre of the play area (above the HUD inset). */
  cx: number;
  cy: number;
  toScreen: (x: number, y: number) => [number, number];
  /** World x range visible on the stage, and the world y of its top edge. */
  x0: number;
  x1: number;
  y1: number;
};

const mapping = (s: Stage, u: number, ox: number, oy: number, toScreen: View['toScreen']): View =>
  ({ u, ox, oy, cx: s.w / 2, cy: playH(s) / 2, toScreen, x0: -ox / u, x1: (s.w - ox) / u, y1: oy / u });

/** Height of the play area in art px (the part of the stage above the HUD inset). */
export const playH = (s: Stage) => Math.max(8, s.h - Math.round(s.insetBottom / s.px));

/** World → stage mapping for a camera. The origin rounds to whole art pixels: everything drawn from it at
 *  integer offsets (tiles, plates, chunk caches) moves in lockstep with no sub-pixel crawl. */
export function viewOf(s: Stage, cam: Pick<Camera, 'x' | 'y' | 'zoom'>): View {
  const u = cam.zoom / s.px;
  const ox = Math.round(s.w / 2 - cam.x * u),
    oy = Math.round(playH(s) / 2 + cam.y * u);
  return mapping(s, u, ox, oy, (x, y) => [ox + x * u, oy - y * u]);
}

/** Stage point the final blit zooms about: him. */
export const pullAt = (f: { hero: { x: number; y: number } }, toScreen: (x: number, y: number) => [number, number]) => toScreen(f.hero.x, f.hero.y + 0.6);

/** Recover the mapping from a toScreen the caller built (the Painter seam passes a function). */
export function viewFrom(s: Stage, toScreen: (x: number, y: number) => [number, number]): View {
  const [ox, oy] = toScreen(0, 0);
  const [x1] = toScreen(1, 0);
  return mapping(s, x1 - ox, ox, oy, toScreen);
}

type StageLayers = {
  under?: (g: CanvasRenderingContext2D) => void;
  /** v6 sprite layer: drawn at the target's full resolution after the stage, in the same shake, roll and zoom, with a
   *  transform mapping 1 unit to 1 stage art px (the actors at 1 CSS px per art px: run/sprites.ts). */
  over?: (g: CanvasRenderingContext2D) => void;
};

export interface PixelStage {
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly stage: Stage;
  /** Resize to a CSS surface; returns true when the buffer changed (call painter.resize then). */
  resize(cssW: number, cssH: number, px: number, insetBottom: number): boolean;
  view(cam: Pick<Camera, 'x' | 'y' | 'zoom'>): View;
  /** Ready the buffer for a frame (identity transform, no smoothing). */
  begin(): CanvasRenderingContext2D;
  /** Blit the buffer to `target` covering (x, y, w, h) CSS px, nearest-neighbour, with the camera's shake (screen
   *  px) and roll. The caller's transform applies (pass its DPR transform). `layers.under` draws at the target's full
   *  resolution before the stage, with a transform mapping 1 unit to 1 stage art px. */
  present(target: CanvasRenderingContext2D, x: number, y: number, cam?: Partial<Camera>, layers?: StageLayers): void;
  dispose(): void;
}

export function createPixelStage(): PixelStage {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  let stage: Stage = stageSize(320, 240, 3);
  canvas.width = stage.w;
  canvas.height = stage.h;
  return {
    canvas,
    g,
    get stage() {
      return stage;
    },
    resize(cssW, cssH, px, insetBottom) {
      const next = stageSize(cssW, cssH, px, insetBottom);
      const changed =
        next.w !== stage.w || next.h !== stage.h || next.px !== stage.px || next.insetBottom !== stage.insetBottom;
      stage = next;
      if (canvas.width !== next.w || canvas.height !== next.h) {
        canvas.width = next.w;
        canvas.height = next.h;
      }
      return changed;
    },
    view: (cam) => viewOf(stage, cam),
    begin() {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, canvas.width, canvas.height);
      return g;
    },
    present(target, x, y, cam, layers) {
      const sx = cam?.shakeX ?? 0,
        sy = cam?.shakeY ?? 0;
      const smooth = target.imageSmoothingEnabled;
      const dw = stage.w * stage.px,
        dh = stage.h * stage.px;
      target.save();
      target.translate(Math.round(x + sx), Math.round(y + sy));
      if (layers?.under) {
        target.save();
        target.scale(stage.px, stage.px);
        layers.under(target);
        target.restore();
      }
      target.imageSmoothingEnabled = false;
      target.drawImage(canvas, 0, 0, dw, dh);
      if (layers?.over) {
        target.save();
        target.scale(stage.px, stage.px);
        target.imageSmoothingEnabled = false;
        layers.over(target);
        target.restore();
      }
      target.restore();
      target.imageSmoothingEnabled = smooth;
    },
    dispose() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
