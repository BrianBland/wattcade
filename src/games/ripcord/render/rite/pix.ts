type G = CanvasRenderingContext2D;

/** 4×4 Bayer matrix (0..15): ordered dither thresholds. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** True when pixel (x, y) is lit at coverage k (0..1) under ordered dither. */
export const dith = (x: number, y: number, k: number) => k > 0 && (k >= 1 || BAYER[(y & 3) * 4 + (x & 3)] < k * 16);

export function px(g: G, x: number, y: number, c: string, w = 1, h = 1) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

/**
 * Scanline-fill a polygon (stage px, flat [x0, y0, x1, y1, …]) at pixel centres. `shade(x, y)` may return a colour
 * per span start (left edge, body, right edge) via `edge`: the leftmost pixel of each row gets `edge[0]`, the
 * rightmost `edge[1]`, so blades and spikes get a lit edge and a dark edge without any stroke.
 */
export function fillPoly(g: G, pts: readonly number[], c: string, edge?: [string | null, string | null], dither?: number) {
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
      const ax = pts[i * 2],
        bx = pts[j * 2];
      xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.ceil(xs[k] - 0.5),
        b = Math.floor(xs[k + 1] - 0.5);
      if (b < a) continue;
      if (dither !== undefined && dither < 1) {
        g.fillStyle = c;
        for (let x = a; x <= b; x++) if (dith(x, y, dither)) g.fillRect(x, y, 1, 1);
        continue;
      }
      g.fillStyle = c;
      g.fillRect(a, y, b - a + 1, 1);
      if (edge) {
        if (edge[0]) {
          g.fillStyle = edge[0];
          g.fillRect(a, y, 1, 1);
        }
        if (edge[1] && b > a) {
          g.fillStyle = edge[1];
          g.fillRect(b, y, 1, 1);
        }
      }
    }
  }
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

/** Bresenham line, `w` px square brush. `skip(x, y)` drops pixels (holes, masks). */
export function line(g: G, x0: number, y0: number, x1: number, y1: number, c: string, w = 1, skip?: (x: number, y: number) => boolean) {
  let x = Math.round(x0),
    y = Math.round(y0);
  const X = Math.round(x1),
    Y = Math.round(y1);
  const dx = Math.abs(X - x),
    dy = -Math.abs(Y - y);
  const sx = x < X ? 1 : -1,
    sy = y < Y ? 1 : -1;
  let err = dx + dy;
  const o = (w - 1) >> 1;
  g.fillStyle = c;
  for (let guard = 0; guard < 4096; guard++) {
    if (!skip || !skip(x, y)) g.fillRect(x - o, y - o, w, w);
    if (x === X && y === Y) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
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
export function disc(g: G, cx: number, cy: number, r: number, c: string, cover = 1) {
  const R = Math.max(0, r);
  const X = Math.round(cx),
    Y = Math.round(cy);
  g.fillStyle = c;
  const n = Math.ceil(R);
  for (let dy = -n; dy <= n; dy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)) + 0.35);
    if (w <= 0 && dy !== 0) continue;
    if (cover < 1) {
      for (let x = X - w; x <= X + w; x++) if (dith(x, Y + dy, cover)) g.fillRect(x, Y + dy, 1, 1);
    } else g.fillRect(X - w, Y + dy, w * 2 + 1, 1);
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

/** Draw a bitmap with its top-left at (x, y); `flip` mirrors it, `tint` replaces every opaque colour but ink. */
export function blit(g: G, bm: Bitmap, x: number, y: number, flip = false, tint?: string) {
  const X = Math.round(x),
    Y = Math.round(y);
  for (let j = 0; j < bm.h; j++) {
    const row = bm.rows[j];
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.' || ch === ' ') continue;
      g.fillStyle = tint && ch !== 'k' ? tint : PAL[ch] ?? ch;
      g.fillRect(X + (flip ? bm.w - 1 - i : i), Y + j, 1, 1);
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

export const hex = (c: string): [number, number, number] => {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

