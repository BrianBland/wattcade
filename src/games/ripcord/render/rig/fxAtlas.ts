// RIPCORD v3 strike FX sprites (owner: Blade; shared with Bestiary). `art/fx.png` (tools/ripcord-art/hero.py, from
// the keyed Grok FX sheet) holds slashes, blood bursts, sparks, a star, dust, a landing ring and speed lines at
// FX_MASTER px per world unit. `drawFx` rotates one at master, box-filters it down to the stage's `u`, cuts the alpha
// hard (pixel-art edges, no blur) and blits it at whole art pixels; sprites are cached per (name, size, angle
// bucket). Renderer-only (canvas).
import fxUrl from './art/fx.png';
import meta from './art/fx.json';

export type FxName = keyof typeof meta.parts;
/** Where the sprite hangs from: its centre, its bottom centre (dust, blood on the ground) or its right edge (speed). */
export type FxPivot = 'c' | 'b' | 'r';
export type FxOpts = {
  /** Size multiplier over the sheet's own world size (1 ≈ a burst a hero-height wide). */
  scale?: number;
  /** Rotation, radians (screen, +y down). */
  angle?: number;
  pivot?: FxPivot;
  /** Mirror horizontally (before rotation). */
  flip?: boolean;
  /** 0..1 coverage: fades by dropping pixels in an ordered 4×4 dither (four steps), never with translucent alpha, so
   *  a fading sprite stays crisp and never muddies the colours under it. */
  alpha?: number;
};

type Part = { rect: number[]; pivots: Record<FxPivot, number[]> };
const parts = meta.parts as Record<FxName, Part>;
const TAU = Math.PI * 2;
const ANGLES = 32;
const ALPHA_CUT = 0.4;
const MAX_CACHED = 320;

type Built = { c: HTMLCanvasElement | OffscreenCanvas; ox: number; oy: number };

class FxAtlas {
  private img: HTMLImageElement | null = null;
  private loading: Promise<void> | null = null;
  private cache = new Map<string, Built>();
  private work: { c: HTMLCanvasElement | OffscreenCanvas; g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

  get ready() {
    return !!this.img;
  }
  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = new Promise<void>((ok) => {
      if (typeof Image === 'undefined') return ok();
      const im = new Image();
      im.onload = () => {
        this.img = im;
        ok();
      };
      im.onerror = () => ok();
      im.src = fxUrl;
    });
    return this.loading;
  }
  release() {
    this.cache.clear();
    this.work = null;
  }

  /** `level` = dither coverage step: 4 full, 3 = 75 %, 2 = 50 %, 1 = 25 %. */
  get(name: FxName, size: number, angle: number, pivot: FxPivot, flip: boolean, level = 4): Built | null {
    if (!this.img) {
      void this.load();
      return null;
    }
    const b = ((Math.round((angle / TAU) * ANGLES) % ANGLES) + ANGLES) % ANGLES;
    const sz = Math.max(2, Math.round(size * 2) / 2);
    const key = `${name}|${sz}|${b}|${pivot}|${flip ? 1 : 0}|${level}`;
    let s = this.cache.get(key);
    if (s) {
      // keep recently used entries at the back
      this.cache.delete(key);
      this.cache.set(key, s);
      return s;
    }
    s = level >= 4 ? this.build(name, sz, (b / ANGLES) * TAU, pivot, flip) : dither(this.get(name, size, angle, pivot, flip, 4)!, level);
    this.cache.set(key, s);
    if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
    return s;
  }

  private canvas(w: number, h: number) {
    if (!this.work || this.work.c.width < w || this.work.c.height < h) {
      const W = Math.max(w, this.work?.c.width ?? 0, 64),
        H = Math.max(h, this.work?.c.height ?? 0, 64);
      const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
      this.work = { c, g: c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D };
    }
    return this.work;
  }

  /** `size` = art px per world unit to draw at (u × scale). */
  private build(name: FxName, size: number, angle: number, pivot: FxPivot, flip: boolean): Built {
    const { rect, pivots } = parts[name];
    const [rx, ry, rw, rh] = rect;
    const pv = pivots[pivot];
    const px = flip ? rw - pv[0] : pv[0],
      py = pv[1];
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [cx, cy] of [[-px, -py], [rw - px, -py], [-px, rh - py], [rw - px, rh - py]]) {
      const x = cx * c - cy * s,
        y = cx * s + cy * c;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const f = meta.master / size; // master px per art px
    const W = Math.ceil((x1 - x0) / f) + 2,
      H = Math.ceil((y1 - y0) / f) + 2;
    const mw = Math.ceil(W * f),
      mh = Math.ceil(H * f);
    const ox = (-x0 + f) / f,
      oy = (-y0 + f) / f;
    const { g } = this.canvas(mw, mh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, mw, mh);
    g.imageSmoothingEnabled = true;
    g.setTransform(c, s, -s, c, ox * f, oy * f);
    if (flip) g.scale(-1, 1);
    g.drawImage(this.img!, rx, ry, rw, rh, flip ? -(rw - px) : -px, -py, rw, rh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const src = g.getImageData(0, 0, mw, mh).data;
    const out = new ImageData(W, H);
    const d = out.data;
    for (let ty = 0; ty < H; ty++) {
      const sy0 = ty * f,
        sy1 = sy0 + f;
      const iy0 = Math.floor(sy0),
        iy1 = Math.min(mh, Math.ceil(sy1));
      for (let tx = 0; tx < W; tx++) {
        const sx0 = tx * f,
          sx1 = sx0 + f;
        const ix0 = Math.floor(sx0),
          ix1 = Math.min(mw, Math.ceil(sx1));
        let r = 0,
          gg = 0,
          b = 0,
          a = 0,
          wsum = 0;
        for (let y = iy0; y < iy1; y++) {
          const wy = Math.min(y + 1, sy1) - Math.max(y, sy0);
          if (wy <= 0) continue;
          let o = (y * mw + ix0) * 4;
          for (let x = ix0; x < ix1; x++, o += 4) {
            const wx = Math.min(x + 1, sx1) - Math.max(x, sx0);
            if (wx <= 0) continue;
            const w = wx * wy;
            const al = src[o + 3] * w;
            r += src[o] * al;
            gg += src[o + 1] * al;
            b += src[o + 2] * al;
            a += al;
            wsum += w;
          }
        }
        if (wsum <= 0 || a / wsum < ALPHA_CUT * 255) continue;
        const o = (ty * W + tx) * 4;
        d[o] = r / a;
        d[o + 1] = gg / a;
        d[o + 2] = b / a;
        d[o + 3] = 255;
      }
    }
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    (cv.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).putImageData(out, 0, 0);
    return { c: cv, ox, oy };
  }
}

/** Ordered 4×4 Bayer thresholds (0..15). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Dither coverage step for an alpha: 4 = full … 1 = a quarter of the pixels. */
export const ditherLevel = (alpha: number) => (alpha > 0.82 ? 4 : alpha > 0.58 ? 3 : alpha > 0.32 ? 2 : 1);
/** True when the art pixel (x, y) survives a fade at `level` (shared by every sprite fade, so fades match). */
export const ditherKeep = (x: number, y: number, level: number) => level >= 4 || BAYER[((y & 3) << 2) | (x & 3)] < level * 4;

/** A copy of a built sprite with pixels dropped in the Bayer pattern for coverage `level` (1..3). */
function dither(src: Built, level: number): Built {
  const W = src.c.width,
    H = src.c.height;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  g.drawImage(src.c, 0, 0);
  const im = g.getImageData(0, 0, W, H);
  const d = im.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!ditherKeep(x, y, level)) d[(y * W + x) * 4 + 3] = 0;
  g.putImageData(im, 0, 0);
  return { c: cv, ox: src.ox, oy: src.oy };
}

/** The shared FX atlas (call `fxAtlas.load()` from a renderer's ready(); `release()` in unmount). */
export const fxAtlas = new FxAtlas();

/**
 * Draw an FX sprite with its pivot at (x, y) in the current transform's art pixels, `u` art px per world unit.
 * Returns false while the atlas is still loading.
 */
export function drawFx(g: CanvasRenderingContext2D, name: FxName, x: number, y: number, u: number, o: FxOpts = {}): boolean {
  const alpha = o.alpha ?? 1;
  if (alpha <= 0.08) return true;
  // Fades drop pixels in a dither (four coverage steps) instead of blending: crisp pixels, no muddy translucency.
  const s = fxAtlas.get(name, u * (o.scale ?? 1), o.angle ?? 0, o.pivot ?? 'c', !!o.flip, ditherLevel(alpha));
  if (!s) return false;
  g.drawImage(s.c, Math.round(x - s.ox), Math.round(y - s.oy));
  return true;
}

/** Every FX name, for previews and warm-up. */
export const FX_NAMES = Object.keys(parts) as FxName[];
