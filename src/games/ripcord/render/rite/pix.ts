// RIPCORD v3 Rite: pixel primitives for the low-resolution stage. Everything here lands on whole art pixels with hard
// edges: spans and single pixels through fillRect, scanline-filled polygons, Bresenham lines, midpoint rings, ordered
// dither, and a baker that turns an authored vector silhouette into palette-snapped pixel art once (hard alpha, a
// material per region, rim light, ink outline). No strokes, arcs or anti-aliased fills ever reach the stage.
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

/**
 * A tapered solid along an axis (a blade, a limb): from (x0, y0) at angle `ang`, `len` px long, half-width `hw(q)` px
 * at q = along/len ∈ [0, 1]. `shade(q, s, x, y)` colours each pixel by its place (s ∈ [-1, 1] across, positive on
 * the side facing the up-left light); a 1-px `ink` outline goes round it.
 */
export function beam(
  g: G,
  x0: number,
  y0: number,
  ang: number,
  len: number,
  hw: (q: number) => number,
  shade: (q: number, s: number, x: number, y: number) => string | null,
  ink: string | null,
) {
  const dx = Math.cos(ang),
    dy = Math.sin(ang),
    nx = -dy,
    ny = dx;
  // the side whose normal points up-left is lit
  const litSign = nx * -0.6 + ny * -0.8 > 0 ? 1 : -1;
  const o = ink ? 1 : 0;
  const pts: number[] = [];
  const N = 8;
  for (let i = 0; i <= N; i++) {
    const q = i / N,
      w = hw(q) + o + 0.5;
    pts.push(x0 + dx * q * len + nx * w, y0 + dy * q * len + ny * w);
  }
  pts.push(x0 + dx * (len + o + 0.5), y0 + dy * (len + o + 0.5));
  for (let i = N; i >= 0; i--) {
    const q = i / N,
      w = hw(q) + o + 0.5;
    pts.push(x0 + dx * q * len - nx * w, y0 + dy * q * len - ny * w);
  }
  pts.push(x0 - dx * (o + 0.5), y0 - dy * (o + 0.5));
  shadePoly(g, pts, (x, y) => {
    const rx = x + 0.5 - x0,
      ry = y + 0.5 - y0;
    const al = rx * dx + ry * dy,
      sd = rx * nx + ry * ny;
    const q = al / len;
    const w = hw(Math.max(0, Math.min(1, q)));
    if (q < 0 || q > 1 || Math.abs(sd) > w) {
      if (!ink) return null;
      return q > -o / len && q < 1 + o / len && Math.abs(sd) <= w + o ? ink : null;
    }
    const s = w > 0 ? sd / w : 0;
    return shade(q, s * litSign, x, y);
  });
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

// ---------------- tiny hand-authored bitmaps ----------------
/** Palette for the bitmaps below (one character per pixel; '.' = clear). */
export const PAL: Record<string, string> = {
  k: '#150c1f', // ink outline
  w: '#f3ead2', // bone
  b: '#bfae8c', // bone shade
  m: '#eef3ff', // porcelain
  M: '#9fb6ff', // glaze
  g: '#ffbf61', // gold
  G: '#a86f2a', // dark gold
  r: '#ff3054', // vermilion
  R: '#8a0a2a', // blood dark
  l: '#dca4ff', // lilac
  L: '#7b4fb0', // lilac dark
  s: '#9a94b8', // steel
  S: '#4c4664', // dark steel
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

// ---------------- the baker: vector silhouette → pixel art ----------------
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

/**
 * One material of a baked plate: the flat key colour it was authored in, and its pixel ramp: `base`, `dark` (dithered
 * in toward the bottom, `shadeFrom` 0..1 of the height), and `rim` for edge pixels facing the light (up-left).
 */
export type Material = { key: string; base: string; dark: string; rim: string | null; shadeFrom?: number; shadeTo?: number };
export type Baked = { c: Canvas; w: number; h: number };

/**
 * Bake an authored drawing into pixel art: `draw` paints flat key colours (one per material) into a w×h canvas with
 * the platform's anti-aliasing; every pixel is then snapped to the nearest key (alpha cut at 50 %), shaded with its
 * material's ramp (ordered dither between base and dark down the height), rim-lit on edges whose neighbour toward the
 * light is empty, and wrapped in a 1-px ink outline. `cuts` (0..1) also bakes dissolve levels: pixels whose dither
 * threshold falls under the level are dropped, so a plate can melt away pixel by pixel.
 */
export function bake(w: number, h: number, draw: (g: G) => void, mats: readonly Material[], ink: string | null, cuts: readonly number[] = []): Baked[] {
  const src = makeCanvas(w, h);
  const sg = src.getContext('2d', { willReadFrequently: true }) as G;
  sg.imageSmoothingEnabled = true;
  draw(sg);
  const data = sg.getImageData(0, 0, w, h).data;
  const keys = mats.map((m) => hex(m.key));
  const ramp = mats.map((m) => ({ base: hex(m.base), dark: hex(m.dark), rim: m.rim ? hex(m.rim) : null, from: m.shadeFrom ?? 0.45, to: m.shadeTo ?? 1 }));
  const idx = new Int8Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    if (a < 128) continue;
    // un-premultiply is unnecessary: getImageData is straight alpha
    const r = data[i * 4],
      gg = data[i * 4 + 1],
      b = data[i * 4 + 2];
    let best = 0,
      d = Infinity;
    for (let k = 0; k < keys.length; k++) {
      const [kr, kg, kb] = keys[k];
      const e = (r - kr) ** 2 + (gg - kg) ** 2 + (b - kb) ** 2;
      if (e < d) {
        d = e;
        best = k;
      }
    }
    idx[i] = best;
  }
  const ik = ink ? hex(ink) : null;
  // ImageData is RGBA bytes; one little-endian u32 per pixel is ABGR.
  const pack = (c: [number, number, number]) => ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && idx[y * w + x] >= 0;
  // Shade every pixel once, then each dissolve level is a masked copy.
  const base = new Uint32Array(w * h);
  const rp = ramp.map((R) => ({ ...R, b: pack(R.base), d: pack(R.dark), r: R.rim ? pack(R.rim) : 0 }));
  const ink32 = ik ? pack(ik) : 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const m = idx[i];
      if (m >= 0) {
        const R = rp[m];
        const k = R.to > R.from ? (y / h - R.from) / (R.to - R.from) : 0;
        let col = dith(x, y, Math.max(0, Math.min(1, k))) ? R.d : R.b;
        if (R.r && (!solid(x - 1, y) || !solid(x, y - 1) || !solid(x - 1, y - 1))) col = R.r;
        base[i] = col;
      } else if (ink32 && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) base[i] = ink32;
    }
  const out: Baked[] = [];
  for (const cut of [0, ...cuts]) {
    const img = new ImageData(w, h);
    const o = new Uint32Array(img.data.buffer);
    if (cut <= 0) o.set(base);
    else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (base[i] && !dith(x * 3 + 1, y * 5 + 2, cut)) o[i] = base[i];
    }
    const c = makeCanvas(w, h);
    (c.getContext('2d') as G).putImageData(img, 0, 0);
    out.push({ c, w, h });
  }
  releaseCanvas(src);
  return out;
}
