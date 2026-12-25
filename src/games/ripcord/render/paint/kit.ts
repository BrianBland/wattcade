// Paint kit: deterministic hashing, small canvases, a bounded cache, pixel-exact raster primitives (integer
// fillRects, no anti-aliasing) and ordered-dither patterns. Everything that builds a cached layer draws with these,
// so cached art is true pixel art; only per-frame light and fog use smooth alpha.
export type G = CanvasRenderingContext2D;
export type Canvas = HTMLCanvasElement;

/** Stable hash of up to three integers to [0, 1). */
export function hash3(a: number, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** mulberry32: a seeded generator for building cached layers (never used per frame). */
export function rng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export type Rng = ReturnType<typeof rng>;
export const irange = (r: Rng, a: number, b: number) => Math.floor(a + (b - a + 1) * r());

/** RGB 0..255 → [hue 0..360, saturation 0..1, value 0..1]. */
export function hsv([r, g, b]: readonly number[]): [number, number, number] {
  const mx = Math.max(r, g, b),
    d = mx - Math.min(r, g, b);
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx / 255];
}

export function makeCanvas(w: number, h: number): Canvas {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
export function ctx2d(c: Canvas): G {
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return g;
}
/** An image, decoded; null without a DOM or on error. */
export function loadImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => {
      // decode off the main thread before the first draw needs it
      const d = (im as HTMLImageElement & { decode?: () => Promise<void> }).decode;
      if (d) d.call(im).then(() => resolve(im), () => resolve(im));
      else resolve(im);
    };
    im.onerror = () => resolve(null);
    im.src = url;
  });
}
/** Releases a canvas's backing store (iPad keeps VRAM until width hits 0). */
export function release(c: Canvas | OffscreenCanvas | undefined | null) {
  if (c) {
    c.width = 0;
    c.height = 0;
  }
}

/** LRU of canvases keyed by string; evicted canvases are released. */
export class CanvasCache<C extends Canvas | OffscreenCanvas = Canvas> {
  private m = new Map<string, C>();
  constructor(private max: number) {}
  get(key: string): C | undefined {
    const c = this.m.get(key);
    if (c) {
      this.m.delete(key);
      this.m.set(key, c);
    }
    return c;
  }
  set(key: string, c: C) {
    const old = this.m.get(key);
    if (old && old !== c) release(old);
    this.m.delete(key);
    this.m.set(key, c);
    while (this.m.size > this.max) {
      const k = this.m.keys().next().value as string;
      release(this.m.get(k));
      this.m.delete(k);
    }
    return c;
  }
  has(key: string) {
    return this.m.has(key);
  }
  clear() {
    for (const c of this.m.values()) release(c);
    this.m.clear();
  }
}

export type RGB = [number, number, number];
export function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex([r, g, b]: RGB) {
  return '#' + ((1 << 24) | (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b)).toString(16).slice(1);
}
const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
/** Mix two #rrggbb colours (k = 0 gives a). */
export function mix(a: string, b: string, k: number) {
  const x = rgb(a),
    y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]);
}
/** Mix two RGB triples (k = 0 gives a). */
export function mixRGB(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
/** Paints a w x h block pixel by pixel through ImageData, far cheaper than a fillRect per pixel. `px` returns the
 *  pixel's colour or null to leave it clear. Draw the result with drawImage (clips and compositing apply), then
 *  release it. */
export function pixels(w: number, h: number, px: (x: number, y: number) => RGB | null): Canvas {
  const c = makeCanvas(w, h),
    g = ctx2d(c);
  const img = g.createImageData(c.width, c.height),
    d = img.data;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const v = px(x, y);
      if (!v) continue;
      const i = (y * c.width + x) * 4;
      d[i] = v[0];
      d[i + 1] = v[1];
      d[i + 2] = v[2];
      d[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}
export const rgba = (h: string, a: number) => {
  const [r, g, b] = rgb(h);
  return `rgba(${r},${g},${b},${a})`;
};
/** n colours from a to b, inclusive. */
export function ramp(a: string, b: string, n: number) {
  return Array.from({ length: n }, (_, i) => mix(a, b, n > 1 ? i / (n - 1) : 0));
}

export function rect(g: G, c: string, x: number, y: number, w: number, h: number) {
  if (w <= 0 || h <= 0) return;
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
/** Filled disc from horizontal spans. */
export function disc(g: G, c: string, cx: number, cy: number, r: number) {
  g.fillStyle = c;
  const R = Math.max(0.5, r);
  for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) {
    const half = Math.sqrt(Math.max(0, R * R - dy * dy));
    const w = Math.round(half * 2);
    if (w > 0) g.fillRect(Math.round(cx - w / 2), Math.round(cy + dy), w, 1);
  }
}
/** Filled ellipse (axis-aligned) from spans. */
export function oval(g: G, c: string, cx: number, cy: number, rx: number, ry: number) {
  g.fillStyle = c;
  const RY = Math.max(0.5, ry);
  for (let dy = -Math.ceil(RY); dy <= Math.ceil(RY); dy++) {
    const k = 1 - (dy * dy) / (RY * RY);
    if (k <= 0) continue;
    const w = Math.round(2 * rx * Math.sqrt(k));
    if (w > 0) g.fillRect(Math.round(cx - w / 2), Math.round(cy + dy), w, 1);
  }
}
/** Bresenham line, w px thick (square brush); `skip` drops pixels. */
export function line(g: G, c: string, x0: number, y0: number, x1: number, y1: number, w = 1, skip?: (x: number, y: number) => boolean) {
  g.fillStyle = c;
  let x = Math.round(x0),
    y = Math.round(y0);
  const X = Math.round(x1),
    Y = Math.round(y1);
  const dx = Math.abs(X - x),
    dy = -Math.abs(Y - y),
    sx = x < X ? 1 : -1,
    sy = y < Y ? 1 : -1;
  let err = dx + dy;
  const o = Math.floor(w / 2);
  for (let i = 0; i < 4096; i++) {
    if (!skip?.(x, y)) g.fillRect(x - o, y - o, w, w);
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
/** Gothic lancet: a rectangle with a pointed top. Base at y (bottom), width w, height h. */
export function lancet(g: G, c: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = c;
  const pointH = Math.min(h, w * 0.9);
  const half = w / 2;
  for (let yy = 0; yy < h; yy++) {
    const fromTop = yy;
    let ww = w;
    if (fromTop < pointH) {
      // two arcs of radius w meeting at the apex
      const t = 1 - fromTop / pointH;
      ww = Math.max(1, Math.round(w * Math.sqrt(1 - t * t * 0.98) * (1 - t * 0.15)));
    }
    g.fillRect(Math.round(x + half - ww / 2), Math.round(y - h + yy), Math.round(ww), 1);
  }
}
/** Round-topped arch. */
export function archR(g: G, c: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = c;
  const r = w / 2;
  for (let yy = 0; yy < h; yy++) {
    let ww = w;
    if (yy < r) {
      const dy = r - yy - 0.5;
      ww = 2 * Math.sqrt(Math.max(0, r * r - dy * dy));
    }
    const wi = Math.round(ww);
    if (wi > 0) g.fillRect(Math.round(x + r - wi / 2), Math.round(y - h + yy), wi, 1);
  }
}
/** Filled triangle-ish spire from base (x0..x1 at y) to apex (ax, ay). */
export function spire(g: G, c: string, x0: number, x1: number, y: number, ax: number, ay: number) {
  g.fillStyle = c;
  const h = y - ay;
  for (let yy = 0; yy <= h; yy++) {
    const t = yy / Math.max(1, h);
    const l = ax + (x0 - ax) * t,
      r = ax + (x1 - ax) * t;
    const L = Math.round(l),
      R = Math.round(r);
    g.fillRect(L, Math.round(ay + yy), Math.max(1, R - L), 1);
  }
}
/** A polygon filled with even-odd scanlines (integer spans). Points as flat [x0,y0,x1,y1,...]. */
export function poly(g: G, c: string, pts: readonly number[]) {
  g.fillStyle = c;
  let y0 = Infinity,
    y1 = -Infinity;
  for (let i = 1; i < pts.length; i += 2) {
    y0 = Math.min(y0, pts[i]);
    y1 = Math.max(y1, pts[i]);
  }
  const n = pts.length / 2;
  const xs: number[] = [];
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const sy = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2],
        ay = pts[i * 2 + 1],
        bx = pts[((i + 1) % n) * 2],
        by = pts[((i + 1) % n) * 2 + 1];
      if (ay <= sy !== by <= sy) xs.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const L = Math.round(xs[k]),
        R = Math.round(xs[k + 1]);
      if (R > L) g.fillRect(L, y, R - L, 1);
    }
  }
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Bayer threshold at (x, y) in [0, 1). */
export const bayer = (x: number, y: number) => (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

const patterns = new Map<string, CanvasPattern | null>();
/** A 4x4 ordered-dither pattern of `c` covering `level`/16 of the pixels (pattern space = the target canvas). */
function ditherPattern(g: G, c: string, level: number): CanvasPattern | string {
  const L = Math.max(0, Math.min(16, Math.round(level)));
  if (L >= 16) return c;
  const key = c + L;
  let p = patterns.get(key);
  if (p === undefined) {
    const t = makeCanvas(4, 4),
      tg = ctx2d(t);
    tg.fillStyle = c;
    for (let i = 0; i < 16; i++) if (BAYER4[i] < L) tg.fillRect(i % 4, Math.floor(i / 4), 1, 1);
    p = g.createPattern(t, 'repeat');
    patterns.set(key, p);
  }
  return p ?? c;
}
/** Fill a rect with a dithered coverage of c (0..1). */
export function dither(g: G, c: string, k: number, x: number, y: number, w: number, h: number) {
  if (k <= 0.02 || w <= 0 || h <= 0) return;
  g.fillStyle = ditherPattern(g, c, k * 16);
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
/** Positive modulo. */
export const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Blit a horizontally looping canvas at scroll offset x (art px), top y. */
export function loop(g: G, c: Canvas, x: number, y: number, W: number) {
  const P = c.width;
  let sx = Math.round(mod(x, P)) - P;
  for (; sx < W; sx += P) if (sx + P > 0) g.drawImage(c, sx, Math.round(y));
}
