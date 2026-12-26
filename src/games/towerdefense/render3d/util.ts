// Shared 3D helpers: deterministic noise and canvas-painted textures.
import * as THREE from 'three';
import { cellNoise, hash3 as h2 } from '../../../core/noise';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export { makeRng as rng } from '../../../core/rng';
export { h2 };
export function vnoise(x: number, y: number, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  return cellNoise(x - xi, y - yi, h2(xi, yi, s), h2(xi + 1, yi, s), h2(xi, yi + 1, s), h2(xi + 1, yi + 1, s));
}
export function fbm(x: number, y: number, s = 0, oct = 4) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) { sum += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return sum / n;
}
/** cellular noise: distance to the nearest and second-nearest feature point, plus the nearest cell's hash; `wrap` cells
 *  across, the grid repeats (so a texture tiles) */
export function worley(x: number, y: number, seed = 0, wrap = 0): { f1: number; f2: number; id: number } {
  const xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, wx = wrap ? ((cx % wrap) + wrap) % wrap : cx, wy = wrap ? ((cy % wrap) + wrap) % wrap : cy;
    const px = cx + h2(wx, wy, seed), py = cy + h2(wx, wy, seed + 1), d = (x - px) ** 2 + (y - py) ** 2;
    if (d < f1) { f2 = f1; f1 = d; id = h2(wx, wy, seed + 2); } else if (d < f2) f2 = d;
  }
  return { f1: Math.sqrt(f1), f2: Math.sqrt(f2), id };
}
export type RGB = [number, number, number];
export const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A material's settings as a string, for telling separately built but identical materials apart: null when one of
 *  them can't be printed. `other` prints what this doesn't (functions, plain objects) or prints it differently. */
export const PRINT_SKIP = ['uuid', 'id', 'name', 'version', 'userData', 'needsUpdate'];
export function matPrint(m: THREE.Material, skip: ReadonlySet<string>, other: (v: unknown) => string | null = () => null): string | null {
  const r = m as unknown as Record<string, unknown>, out: string[] = [m.type];
  for (const k of Object.keys(r).sort()) {
    if (skip.has(k) || k.startsWith('_')) continue;
    const v = r[k];
    let s = other(v);
    if (s === null) {
      if (v === null || (typeof v !== 'object' && typeof v !== 'function')) s = String(v);
      else if ((v as THREE.Color).isColor) s = (v as THREE.Color).getHexString();
      else if ((v as THREE.Texture).isTexture) s = (v as THREE.Texture).uuid;
      else if ((v as THREE.Vector2).isVector2 || (v as THREE.Euler).isEuler) s = (v as THREE.Vector2).toArray().join(',');
      else return null;
    }
    out.push(k + '=' + s);
  }
  return out.join(';');
}
/** prints arrays and plain objects (a material's `defines`) */
export const printPlain = (v: unknown) => (Array.isArray(v) || (v && Object.getPrototypeOf(v) === Object.prototype) ? JSON.stringify(v) : null);

export function textureCanvas(w: number, h: number) {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c;
}

// Painting a texture is a few hundred milliseconds of noise per 512² canvas, and the 3D modules paint dozens as they
// load: done at once, that froze the page (the overworld the rider is still riding) for seconds. While loading (the
// modules' import, until the first World3D.load ends, and every World3D.load), `paint` hands back the texture at once
// and fills it a few rows at a time in short tasks between frames; `paintsDone()` resolves when every queued texture is
// filled (World3D.load waits for it), and `painted(t)` finishes one now for code that reads its pixels. Otherwise
// (mid-ride, so a model never shows blank) and in a worker (no document) it paints straight away.
const PAINT_SLICE_MS = 6;
let paintHolds = 1, importHold = true;
/** Defer paints until the returned release is called (World3D.load). */
export function deferPaints(): () => void {
  paintHolds++;
  useSkins();
  let held = true;
  return () => { if (held) { held = false; paintHolds--; } };
}
/** The 3D modules have loaded (the first World3D.load ended): paints made from now on, outside a load, are immediate. */
export function endImportPaints() { if (importHold) { importHold = false; paintHolds--; } }
const paintJobs = new Map<THREE.Texture, (until: number) => boolean>();
let paintTimer: ReturnType<typeof setTimeout> | null = null;
let paintWaiters: Array<() => void> = [];
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function pumpPaints() {
  paintTimer = null;
  const until = clock() + PAINT_SLICE_MS;
  for (const [t, job] of paintJobs) {
    if (job(until)) paintJobs.delete(t);
    if (clock() >= until) break;
  }
  if (paintJobs.size) paintTimer = setTimeout(pumpPaints, 0);
  else { const w = paintWaiters; paintWaiters = []; for (const r of w) r(); }
}
/** Resolves once every texture `paint` has queued is filled. */
export function paintsDone(): Promise<void> {
  return paintJobs.size ? new Promise((r) => paintWaiters.push(r)) : Promise.resolve();
}
/** Fill `t` now if `paint` is still working on it (for code that reads its pixels). */
export function painted(t: THREE.Texture) {
  const job = paintJobs.get(t);
  if (job) { job(Infinity); paintJobs.delete(t); }
}

export function paint(w: number, h: number, fn: (x: number, y: number) => RGB, srgb = true) {
  const c = textureCanvas(w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  const start = () => {
    const g = c.getContext('2d')!; const img = g.createImageData(w, h);
    let y = 0;
    queuePaint(t, (until: number) => {
      for (; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = fn(x, y), i = (y * w + x) * 4;
          img.data[i] = p[0]; img.data[i + 1] = p[1]; img.data[i + 2] = p[2]; img.data[i + 3] = 255;
        }
        if (y + 1 < h && clock() >= until) { y++; return false; }
      }
      g.putImageData(img, 0, 0); t.needsUpdate = true;
      return true;
    });
  };
  start();
  if (importing) skins.push({ t, c, w, h, start });
  return t;
}
/** Fill `t` with `job` (paints rows until the clock passes `until`; true once done) between frames while paints are
 *  held, as `paint` does, else at once. For textures `paint` can't make (alpha, several sheets from one pass). */
export function queuePaint(t: THREE.Texture, job: (until: number) => boolean) {
  if (typeof document === 'undefined' || paintHolds <= 0) job(Infinity);
  else { paintJobs.set(t, job); paintTimer ??= setTimeout(pumpPaints, 0); }
}

// A live update brings its own copy of these modules, and a copy never leaves the page: every version would keep the skins
// it painted at import (about 48 MB). So a live version that starts loading a level tells the other live versions, and they
// let go of theirs. Two copies stay painted, or the next ride would load slower: the version in use, and the one built
// into the app, which the lobby loads ahead whatever version the rider is on. A live version the rider goes back to paints
// its skins again behind the loading card.
const LIVE = typeof document !== 'undefined' && typeof location !== 'undefined' && !import.meta.url.startsWith(location.origin);
const SKINS = 'dynamo:skins', skins: Array<{ t: THREE.Texture; c: ReturnType<typeof textureCanvas>; w: number; h: number; start(): void }> = [];
let importing = LIVE, using = false, bare = false;
if (LIVE) addEventListener(SKINS, () => {
  if (using || bare) return;
  bare = true;
  for (const { t, c } of skins) { paintJobs.delete(t); c.width = c.height = 1; }
});
function useSkins() {
  if (!LIVE) return;
  importing = false; using = true;
  dispatchEvent(new Event(SKINS)); // every copy hears it before this returns
  using = false;
  if (bare) { bare = false; for (const { c, w, h, start } of skins) { c.width = w; c.height = h; start(); } }
}
/** The clock `queuePaint` jobs compare `until` against. */
export const paintClock = clock;
/** weathered stone as Voronoi patches instead of plain noise: each patch its own shade (some warmer, some ashen),
 *  hairline cracks along the patch borders with pale worn lips beside them, a fine grain over all. `cells` patches
 *  across the texture (it tiles, since the cell grid wraps). */
export function stoneTex(base: number, seed: number, cells = 6, size = 256) {
  const B = hex(base), s = cells / size;
  return paint(size, size, (px, py) => {
    const { f1, f2, id } = worley(px * s, py * s, seed, cells), e = f2 - f1, g = (h2(px, py, seed + 3) - 0.5) * 0.08 + (vnoise(px / 5, py / 5, seed + 4) - 0.5) * 0.14;
    const k = 0.78 + id * 0.36 + g + smooth(0.12, 0.03, e) * 0.18 - smooth(0.035, 0.0, e) * 0.55, warm = (id - 0.5) * 0.08;
    return [B[0] * k * (1 + warm), B[1] * k, B[2] * k * (1 - warm)];
  });
}
