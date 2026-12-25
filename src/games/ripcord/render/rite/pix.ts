import { rgb as hex } from '../paint/kit';
import { line as kitLine } from '../paint/kit';

type G = CanvasRenderingContext2D;

/** 4×4 Bayer matrix (0..15): ordered dither thresholds. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** True when pixel (x, y) is lit at coverage k (0..1) under ordered dither. */
export const dith = (x: number, y: number, k: number) => k > 0 && (k >= 1 || BAYER[(y & 3) * 4 + (x & 3)] < k * 16);

export function px(g: G, x: number, y: number, c: string, w = 1, h = 1) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Scanline-fill a polygon, colouring each pixel by `shade(x, y)` (null skips it); runs of one colour merge into one rect. */
export function shadePoly(g: G, pts: readonly number[], shade: (x: number, y: number) => string | null) {
  const n = pts.length >> 1;
  if (n < 3) return;
  let y0 = Infinity,
    y1 = -Infinity;
  for (let i = 1; i < pts.length; i += 2) {
    if (pts[i] < y0) y0 = pts[i];
    if (pts[i] > y1) y1 = pts[i];
  }
  const ys = Math.max(-2, Math.ceil(y0 - 0.5)),
    ye = Math.min(4096, Math.floor(y1 - 0.5));
  const xs: number[] = [];
  for (let y = ys; y <= ye; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ay = pts[i * 2 + 1],
        by = pts[j * 2 + 1];
      if (ay > cy === by > cy) continue;
      xs.push(pts[i * 2] + ((cy - ay) / (by - ay)) * (pts[j * 2] - pts[i * 2]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(-2, Math.ceil(xs[k] - 0.5)),
        b = Math.min(4096, Math.floor(xs[k + 1] - 0.5));
      let run: string | null = null,
        rx = a;
      for (let x = a; x <= b + 1; x++) {
        const c = x <= b ? shade(x, y) : null;
        if (c === run) continue;
        if (run) {
          g.fillStyle = run;
          g.fillRect(rx, y, x - rx, 1);
        }
        run = c;
        rx = x;
      }
    }
  }
}

/** Bresenham line, `w` px square brush. `skip(x, y)` drops pixels (holes, masks). (An even brush leans right and down
 *  here, left and up in the painter's.) */
export function line(g: G, x0: number, y0: number, x1: number, y1: number, c: string, w = 1, skip?: (x: number, y: number) => boolean) {
  const o = w & 1 ? 0 : 1;
  kitLine(g, c, x0 + o, y0 + o, x1 + o, y1 + o, w, skip);
}

/**
 * Midpoint ellipse ring (radii rx, ry), `thick` px wide inward. `cover` 0..1 thins it with ordered dither (a ring
 * fading out by losing pixels, not by alpha). `clip` = [x0, y0, x1, y1] skips what is off the stage.
 */
export function ring(g: G, cx: number, cy: number, rx: number, ry: number, c: string, thick = 1, cover = 1, clip?: readonly number[]) {
  if (rx < 0.5 || ry < 0.5) return;
  const X = Math.round(cx),
    Y = Math.round(cy);
  g.fillStyle = c;
  // Sample the outline at a step of ~1 px along its length; duplicate hits are harmless (same colour).
  const steps = Math.max(12, Math.ceil(Math.PI * 2 * Math.max(rx, ry)));
  let lx = NaN,
    ly = NaN;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    for (let k = 0; k < thick; k++) {
      const x = X + Math.round(ca * (rx - k)),
        y = Y + Math.round(sa * (ry - k));
      if (k === 0) {
        if (x === lx && y === ly) break;
        lx = x;
        ly = y;
      }
      if (clip && (x < clip[0] || y < clip[1] || x >= clip[2] || y >= clip[3])) continue;
      if (cover < 1 && !dith(x, y, cover)) continue;
      g.fillRect(x, y, 1, 1);
    }
  }
}

/** A filled disc of whole pixels. */
export function disc(g: G, cx: number, cy: number, r: number, c: string) {
  const R = Math.max(0, r);
  const X = Math.round(cx),
    Y = Math.round(cy);
  g.fillStyle = c;
  const n = Math.ceil(R);
  for (let dy = -n; dy <= n; dy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)) + 0.35);
    if (w <= 0 && dy !== 0) continue;
    g.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
}

/** Palette for the bitmaps below (one character per pixel; '.' = clear). */
export const PAL: Record<string, string> = {
  k: '#150c1f', // ink outline
  w: '#f3ead2', // bone
  b: '#bfae8c', // bone shade
  m: '#eef3ff', // porcelain
  M: '#9fb6ff', // glaze
  g: '#ffbf61', // gold
  G: '#a86f2a', // dark gold
  l: '#dca4ff', // lilac
  L: '#7b4fb0', // lilac dark
  y: '#fff6dc', // hot white
};

export type Bitmap = { w: number; h: number; rows: readonly string[] };
export const bitmap = (rows: readonly string[]): Bitmap => ({ w: Math.max(...rows.map((r) => r.length)), h: rows.length, rows });

/** Draw a bitmap with its top-left at (x, y). */
export function blit(g: G, bm: Bitmap, x: number, y: number) {
  const X = Math.round(x),
    Y = Math.round(y);
  for (let j = 0; j < bm.h; j++) {
    const row = bm.rows[j];
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.' || ch === ' ') continue;
      g.fillStyle = PAL[ch] ?? ch;
      g.fillRect(X + i, Y + j, 1, 1);
    }
  }
}

export type Canvas = HTMLCanvasElement | OffscreenCanvas;
export const hasCanvas = () => typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined';
export function makeCanvas(w: number, h: number): Canvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}
export function releaseCanvas(c: Canvas | null | undefined) {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

export { hex };

