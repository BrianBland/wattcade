// RIPCORD v3 Rite: the ink atlas (`art/ink.png`, tools/ripcord-art/rite.py from Grok's 50-afterimage and 51-fx-ink
// sheets). Two kinds of sprite at INK_MASTER px per world unit:
//   - poses: the ink-shadow hero frozen mid-cut (dash, cleave, rise, spin, kneel, iaido). `pose` re-lights one for
//     the stage: box-filtered down to `u`, hard alpha, the sheet's pale outline turned to ink, a closed 1 px outline
//     in the soul's colour (full on the side facing the light, deep on the other), the eye slits lit.
//   - FX: slash1..3, splat1..2, feathers, ash, ring, pillar, crescent (`drawInk`, rotated, dithered fades like
//     Blade's FX atlas).
// Sprites are cached per (name, size, angle bucket, flip, look) and bounded. Renderer-only (canvas).
import inkUrl from './art/ink.png';
import meta from './art/ink.json';
import { ditherKeep, ditherLevel } from '../rig/fxAtlas';
import { hex, makeCanvas, type Canvas } from './pix';

export type InkName = keyof typeof meta.parts;
export type PoseName = 'dash' | 'cleave' | 'rise' | 'spin' | 'kneel' | 'iaido';
export const POSES: readonly PoseName[] = ['dash', 'cleave', 'rise', 'spin', 'kneel', 'iaido'];
type Part = { rect: number[]; pivots: Record<string, number[]> };
const parts = meta.parts as Record<InkName, Part>;
export const INK_MASTER = meta.master;
const TAU = Math.PI * 2;
const ANGLES = 32;
const ALPHA_CUT = 0.42;
const MAX_CACHED = 160;

export type InkSprite = { c: Canvas; ox: number; oy: number; w: number; h: number };
/** How a pose is lit: the rim colour, the eye colour, the light's screen direction (toward the light). */
export type PoseLook = { rim: string; eye: string; light: [number, number] };

class InkAtlas {
  private img: HTMLImageElement | null = null;
  private loading: Promise<void> | null = null;
  private cache = new Map<string, InkSprite>();
  private work: { c: Canvas; g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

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
      im.src = inkUrl;
    });
    return this.loading;
  }
  release() {
    this.cache.clear();
    this.work = null;
  }
  get size() {
    return this.cache.size;
  }

  private hit(key: string) {
    const s = this.cache.get(key);
    if (s) {
      this.cache.delete(key);
      this.cache.set(key, s);
    }
    return s;
  }
  private put(key: string, s: InkSprite) {
    this.cache.set(key, s);
    while (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
    return s;
  }

  /** An FX sprite at `size` art px per unit, rotated `angle`, faded to dither `level` (4 = full). */
  fx(name: InkName, size: number, angle: number, pivot: 'c' | 'b', flip: boolean, level = 4): InkSprite | null {
    if (!this.img) {
      void this.load();
      return null;
    }
    const b = ((Math.round((angle / TAU) * ANGLES) % ANGLES) + ANGLES) % ANGLES;
    const sz = Math.max(2, Math.round(size * 2) / 2);
    const key = `f|${name}|${sz}|${b}|${pivot}|${flip ? 1 : 0}|${level}`;
    const hit = this.hit(key);
    if (hit) return hit;
    const base = level >= 4 ? this.build(name, sz, (b / ANGLES) * TAU, pivot, flip) : this.fx(name, size, angle, pivot, flip, 4);
    if (!base) return null;
    return this.put(key, level >= 4 ? base : fade(base, level));
  }

  /** A re-lit pose at `u` art px per unit (feet pivot), mirrored for a hero facing left. */
  pose(name: PoseName, u: number, flip: boolean, look: PoseLook, level = 4): InkSprite | null {
    if (!this.img) {
      void this.load();
      return null;
    }
    const sz = Math.max(4, Math.round(u * 2) / 2);
    const key = `p|${name}|${sz}|${flip ? 1 : 0}|${look.rim}|${look.eye}|${look.light.join(',')}|${level}`;
    const hit = this.hit(key);
    if (hit) return hit;
    if (level < 4) {
      const full = this.pose(name, u, flip, look, 4);
      return full && this.put(key, fade(full, level));
    }
    const raw = this.build(name, sz, 0, 'b', flip);
    return raw && this.put(key, relight(raw, look, flip));
  }

  private canvas(w: number, h: number) {
    if (!this.work || this.work.c.width < w || this.work.c.height < h) {
      const W = Math.max(w, this.work?.c.width ?? 0, 64),
        H = Math.max(h, this.work?.c.height ?? 0, 64);
      const c = makeCanvas(W, H);
      this.work = { c, g: c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D };
    }
    return this.work;
  }

  /** Rotate at master, box-filter down to `size` px per unit, cut the alpha hard. */
  private build(name: InkName, size: number, angle: number, pivot: string, flip: boolean): InkSprite {
    const { rect, pivots } = parts[name];
    const [rx, ry, rw, rh] = rect;
    const pv = pivots[pivot] ?? pivots.c ?? [rw / 2, rh / 2];
    const pxx = flip ? rw - pv[0] : pv[0],
      pyy = pv[1];
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [cx, cy] of [
      [-pxx, -pyy],
      [rw - pxx, -pyy],
      [-pxx, rh - pyy],
      [rw - pxx, rh - pyy],
    ]) {
      const x = cx * c - cy * s,
        y = cx * s + cy * c;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const f = INK_MASTER / size; // master px per art px
    const W = Math.ceil((x1 - x0) / f) + 2,
      H = Math.ceil((y1 - y0) / f) + 2;
    const mw = Math.ceil(W * f),
      mh = Math.ceil(H * f);
    const ox = (-x0 + f) / f,
      oy = (-y0 + f) / f;
    const { g } = this.canvas(mw, mh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, mw, mh);
    g.imageSmoothingEnabled = f < 1 ? false : true;
    g.setTransform(c, s, -s, c, ox * f, oy * f);
    if (flip) g.scale(-1, 1);
    g.drawImage(this.img!, rx, ry, rw, rh, flip ? -(rw - pxx) : -pxx, -pyy, rw, rh);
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
    const cv = makeCanvas(W, H);
    (cv.getContext('2d') as CanvasRenderingContext2D).putImageData(out, 0, 0);
    return { c: cv, ox, oy, w: W, h: H };
  }
}

/** Ink ramp for the shadow body, darkest first (canon ink #170f24 sits between the two darkest), lifted a step so the
 *  shadow still reads against a world drained to ink. */
const BODY = [
  [12, 7, 22],
  [30, 20, 48],
  [54, 38, 84],
];
const mixC = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

/** Re-light a pose: ink body in three values, the sheet's pale outline → ink; a closed 1 px soul outline around the
 *  silhouette (full rim colour on the side facing the light, a deep rim on the other), lit eyes. One px larger all
 *  round than the sprite it re-lights. */
function relight(s: InkSprite, look: PoseLook, flip: boolean): InkSprite {
  const g = s.c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const d = g.getImageData(0, 0, s.w, s.h).data;
  const W = s.w,
    H = s.h;
  const OW = W + 2,
    OH = H + 2;
  const rim = hex(look.rim),
    rimLo = mixC(rim, BODY[0], 0.55),
    eye = hex(look.eye);
  const lx = Math.sign(Math.round(look.light[0] * 1.4)) * (flip ? -1 : 1),
    ly = Math.sign(Math.round(look.light[1] * 1.4));
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
  const out = new ImageData(OW, OH);
  const o = out.data;
  const put = (x: number, y: number, c: number[]) => {
    const i = ((y + 1) * OW + x + 1) * 4;
    o[i] = c[0];
    o[i + 1] = c[1];
    o[i + 2] = c[2];
    o[i + 3] = 255;
  };
  for (let y = -1; y <= H; y++)
    for (let x = -1; x <= W; x++) {
      if (!solid(x, y)) {
        // outside: an outline pixel if it touches the body; lit when the body lies behind it, away from the light
        if (!(solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) continue;
        put(x, y, solid(x - lx, y - ly) || solid(x - lx, y) || solid(x, y - ly) ? rim : rimLo);
        continue;
      }
      const i = (y * W + x) * 4;
      const lum = (d[i] * 0.3 + d[i + 1] * 0.55 + d[i + 2] * 0.15) / 255;
      const edge = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1);
      let c: number[];
      if (edge) c = !solid(x + lx, y + ly) || !solid(x + lx, y) ? BODY[2] : BODY[0];
      else if (lum > 0.55)
        // pale interior pixels are the eye slits and the halo's spikes: the eyes glow, the halo stays pewter
        c = y < H * 0.45 && lum > 0.7 ? eye : [104, 92, 122];
      else c = lum > 0.2 ? BODY[2] : lum > 0.1 ? BODY[1] : BODY[0];
      put(x, y, c);
    }
  const cv = makeCanvas(OW, OH);
  (cv.getContext('2d') as CanvasRenderingContext2D).putImageData(out, 0, 0);
  return { c: cv, ox: s.ox + 1, oy: s.oy + 1, w: OW, h: OH };
}

/** A copy with pixels dropped in the shared Bayer pattern for coverage `level` (1..3). */
function fade(src: InkSprite, level: number): InkSprite {
  const cv = makeCanvas(src.w, src.h);
  const g = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.drawImage(src.c, 0, 0);
  const im = g.getImageData(0, 0, src.w, src.h);
  const d = im.data;
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) if (!ditherKeep(x, y, level)) d[(y * src.w + x) * 4 + 3] = 0;
  g.putImageData(im, 0, 0);
  return { ...src, c: cv };
}

export const inkAtlas = new InkAtlas();

/** Draw an ink FX sprite with its pivot at (x, y) (stage art px); false while the atlas loads. */
export function drawInk(
  g: CanvasRenderingContext2D,
  name: InkName,
  x: number,
  y: number,
  u: number,
  o: { scale?: number; angle?: number; pivot?: 'c' | 'b'; flip?: boolean; alpha?: number } = {},
): boolean {
  const alpha = o.alpha ?? 1;
  if (alpha <= 0.08) return true;
  const s = inkAtlas.fx(name, u * (o.scale ?? 1), o.angle ?? 0, o.pivot ?? 'c', !!o.flip, ditherLevel(alpha));
  if (!s) return false;
  g.drawImage(s.c, Math.round(x - s.ox), Math.round(y - s.oy));
  return true;
}

/** Draw a lit pose with its feet at (x, y). */
export function drawPose(g: CanvasRenderingContext2D, name: PoseName, x: number, y: number, u: number, flip: boolean, look: PoseLook, alpha = 1): InkSprite | null {
  if (alpha <= 0.08) return null;
  const s = inkAtlas.pose(name, u, flip, look, ditherLevel(alpha));
  if (s) g.drawImage(s.c, Math.round(x - s.ox), Math.round(y - s.oy));
  return s;
}
