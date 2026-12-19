// RIPCORD v3 Bestiary: the shipped foe cutouts (tools/ripcord-art/foes.mjs keys and quantises the Grok sheets into
// art/foes/*.png at `ref` art px per unit). At runtime each is box-resampled to the stage's `u` with a hard alpha
// edge and a 1-px ink outline (pixel discipline at any stage scale), then cached by foeSprites.ts. Until
// `loadFoeArt()` resolves (or if it fails) the procedural rig draws instead.
import manifest from './art/foes/manifest.json';

type Entry = { w: number; h: number; ax: number; ay: number; ref: number };
export type ArtName = keyof typeof manifest.sprites;
export type Raw = { data: Uint8ClampedArray; w: number; h: number; ax: number; ay: number; ref: number; cx: number };

const ENTRIES = manifest.sprites as Record<string, Entry>;
const urls = import.meta.glob('./art/foes/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const raws = new Map<string, Raw>();
let loading: Promise<void> | null = null;

export const hasArt = (name: string) => raws.has(name);
export const artEntry = (name: string): Entry | undefined => ENTRIES[name];
export const rawArt = (name: string) => raws.get(name);

/** Decode every cutout once (the renderer's ready()). Resolves even if some fail (procedural fallback). */
export function loadFoeArt(): Promise<void> {
  if (loading) return loading;
  if (typeof document === 'undefined') return (loading = Promise.resolve());
  loading = Promise.all(
    Object.keys(ENTRIES).map(async (name) => {
      const url = urls[`./art/foes/${name}.png`];
      if (!url) return;
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        let sx = 0,
          n = 0;
        for (let i = 0; i < c.width * c.height; i++)
          if (data[i * 4 + 3] > 127) {
            sx += i % c.width;
            n++;
          }
        const e = ENTRIES[name];
        raws.set(name, { data, w: c.width, h: c.height, ax: e.ax, ay: e.ay, ref: e.ref, cx: n ? sx / n : e.ax });
      } catch {
        /* procedural fallback */
      }
    }),
  ).then(() => undefined);
  return loading;
}

/** Test/dispose hook. */
export function releaseFoeArt() {
  raws.clear();
  loading = null;
}

const OUTLINE = [14, 8, 24];
const RIM_TOP = [255, 214, 236];
const RIM_BACK = [255, 140, 200];
const GOLD = [
  [42, 20, 6],
  [112, 64, 26],
  [185, 131, 47],
  [235, 184, 83],
  [255, 241, 166],
];

/** plain · flash (the white hit frame) · hurt (bleached, detail kept: the rest of the hold) · ally (freed, gold). */
export type ArtMode = 'plain' | 'flash' | 'hurt' | 'ally';

/**
 * Resample a cutout to `scale` (target px per source px) with a box filter and a hard alpha edge, optionally recolour
 * (ally gold, hit flash white), and wrap it in a 1-px outline. Returns RGBA plus the scaled anchor (1 px padding).
 */
export function resample(
  r: Raw,
  scale: number,
  mode: ArtMode = 'plain',
  outline = true,
): { data: Uint8ClampedArray; w: number; h: number; ax: number; ay: number } {
  const pad = outline ? 1 : 0;
  const ow = Math.max(1, Math.round(r.w * scale)),
    oh = Math.max(1, Math.round(r.h * scale));
  const W = ow + pad * 2,
    H = oh + pad * 2;
  const o = new Uint8ClampedArray(W * H * 4);
  const s = r.data;
  for (let oy = 0; oy < oh; oy++) {
    const ay = (oy / oh) * r.h,
      by = ((oy + 1) / oh) * r.h;
    for (let ox = 0; ox < ow; ox++) {
      const ax = (ox / ow) * r.w,
        bx = ((ox + 1) / ow) * r.w;
      let R = 0,
        G = 0,
        B = 0,
        A = 0,
        tot = 0;
      const y0 = Math.floor(ay),
        y1 = Math.max(y0 + 1, Math.ceil(by)),
        x0 = Math.floor(ax),
        x1 = Math.max(x0 + 1, Math.ceil(bx));
      for (let y = y0; y < y1 && y < r.h; y++)
        for (let x = x0; x < x1 && x < r.w; x++) {
          const i = (y * r.w + x) * 4;
          tot++;
          if (s[i + 3] < 128) continue;
          A++;
          R += s[i];
          G += s[i + 1];
          B += s[i + 2];
        }
      if (!tot || A / tot < 0.42) continue;
      const k = ((oy + pad) * W + ox + pad) * 4;
      R /= A;
      G /= A;
      B /= A;
      if (mode === 'flash') R = G = B = 250;
      else if (mode === 'hurt') {
        // the hold after the white frame: bleached toward a hot pink-white, detail kept
        R = 255 - (255 - R) * 0.5;
        G = 232 - (255 - G) * 0.62;
        B = 238 - (255 - B) * 0.6;
      } else if (mode === 'ally') {
        const L = (R * 0.3 + G * 0.59 + B * 0.11) / 255;
        const c = GOLD[Math.min(4, Math.floor(L * 5.5))];
        [R, G, B] = c;
      }
      o[k] = R;
      o[k + 1] = G;
      o[k + 2] = B;
      o[k + 3] = 255;
    }
  }
  // rim light: stained-glass rose from above and behind (sprites face +x), so dark iron still reads on violet
  if (mode !== 'flash' && mode !== 'hurt')
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = (y * W + x) * 4;
        if (o[k + 3] !== 255) continue;
        const top = o[k - W * 4 + 3] === 0,
          back = o[k - 4 + 3] === 0;
        if (!top && !back) continue;
        const m = back ? 0.5 : 0.32;
        const R = back ? RIM_BACK : RIM_TOP;
        o[k] += (R[0] - o[k]) * m;
        o[k + 1] += (R[1] - o[k + 1]) * m;
        o[k + 2] += (R[2] - o[k + 2]) * m;
      }
  if (outline)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        if (o[k + 3]) continue;
        const hit =
          (x > 0 && o[k - 4 + 3] === 255) ||
          (x < W - 1 && o[k + 4 + 3] === 255) ||
          (y > 0 && o[k - W * 4 + 3] === 255) ||
          (y < H - 1 && o[k + W * 4 + 3] === 255);
        if (!hit) continue;
        o[k] = mode === 'flash' ? 90 : OUTLINE[0];
        o[k + 1] = mode === 'flash' ? 60 : OUTLINE[1];
        o[k + 2] = mode === 'flash' ? 90 : OUTLINE[2];
        o[k + 3] = 254; // outline marker (kept out of later edge tests)
      }
  return { data: o, w: W, h: H, ax: Math.round(r.ax * scale) + pad, ay: Math.round(r.ay * scale) + pad };
}

/**
 * Keep one side of a straight cut through (cx, cy) with normal (nx, ny) (px, y down) and paint a gore band along the
 * cut (blood or oil, gold flecks). Returns the kept pixels' centroid (the half's spin pivot).
 */
export function splitRGBA(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  side: 1 | -1,
  oil = false,
): { data: Uint8ClampedArray; px: number; py: number } {
  const o = new Uint8ClampedArray(src.length);
  const face = oil ? [[28, 22, 40], [44, 36, 64], [16, 12, 26]] : [[255, 48, 84], [212, 26, 64], [138, 10, 42]];
  let sx = 0,
    sy = 0,
    n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (!src[k + 3]) continue;
      const d = ((x + 0.5 - cx) * nx + (y + 0.5 - cy) * ny) * side;
      if (d < 0) continue;
      if (d < 2.4 && src[k + 3] === 255) {
        const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        const c = hsh % 9 === 0 ? [255, 214, 106] : face[d < 1 ? 0 : d < 1.8 ? 1 : 2];
        o[k] = c[0];
        o[k + 1] = c[1];
        o[k + 2] = c[2];
      } else {
        o[k] = src[k];
        o[k + 1] = src[k + 1];
        o[k + 2] = src[k + 2];
      }
      o[k + 3] = 255;
      sx += x + 0.5;
      sy += y + 0.5;
      n++;
    }
  // re-outline the cut edge
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (o[k + 3]) continue;
      const kept = (x > 0 && o[k - 1] === 255) || (x < w - 1 && o[k + 7] === 255) || (y > 0 && o[k - w * 4 + 3] === 255) || (y < h - 1 && o[k + w * 4 + 3] === 255);
      if (!kept || !src[k + 3]) continue;
      o[k] = 60;
      o[k + 1] = 4;
      o[k + 2] = 20;
      o[k + 3] = 254;
    }
  return { data: o, px: n ? sx / n : cx, py: n ? sy / n : cy };
}
