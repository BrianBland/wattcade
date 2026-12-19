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
/** The cutout to draw for a look: the templar's shieldless body once its shield is broken (`-bare`). */
export const bodyArt = (look: string, armor: boolean, img: 'idle' | 'attack' = 'idle') =>
  look === 'knight' && !armor && raws.has(`${look}-${img}-bare`) ? `${look}-${img}-bare` : `${look}-${img}`;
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
        const raw = { data, w: c.width, h: c.height, ax: e.ax, ay: e.ay, ref: e.ref, cx: n ? sx / n : e.ax };
        raws.set(name, raw);
        const sh = SHIELDS[name];
        if (sh) raws.set(`${name}-bare`, stripShield(raw, sh));
      } catch {
        /* procedural fallback */
      }
    }),
  ).then(() => undefined);
  return loading;
}

/**
 * The templar's kite shield in each cutout (source px of tools/ripcord-art/foes.mjs output). Once the shield breaks
 * (sim: `armor` false) the part overhanging his body is cleared and the rest is refilled from his own plate a little
 * further along (`from`), shaded: a shieldless templar never carries a red-cross shield.
 */
type Shield = {
  poly: ReadonlyArray<readonly [number, number]>;
  /** Shield pixels that cover his body (the rest overhang and go). */
  body: (x: number, y: number) => boolean;
  /** Where to take the plate that was behind it. */
  from: (x: number, y: number) => readonly [number, number];
};
export const SHIELDS: Record<string, Shield> = {
  'knight-idle': {
    poly: [[0, 47], [42, 46], [41, 70], [37, 92], [28, 104], [20, 113], [12, 104], [4, 92], [0, 80]],
    body: (x, y) => x >= (y < 95 ? 22 : 12),
    from: (x, y) => [x + (y < 95 ? 18 : 24), y],
  },
  'knight-attack': {
    poly: [[67, 58], [80, 56], [93, 59], [92, 80], [88, 96], [81, 106], [74, 112], [69, 101], [66, 80]],
    body: (x, y) => x <= (y < 92 ? 70 : 80),
    from: (x, y) => [x - 14, y],
  },
};
function inPoly(poly: ReadonlyArray<readonly [number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** A copy of a cutout with its shield struck off (pure: exported for tests). */
export function stripShield(r: Raw, sh: Shield): Raw {
  const src = r.data;
  const data = new Uint8ClampedArray(src);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const i = (y * r.w + x) * 4;
      if (src[i + 3] < 128 || !inPoly(sh.poly, x + 0.5, y + 0.5)) continue;
      if (!sh.body(x, y)) {
        data[i + 3] = 0;
        continue;
      }
      const [sx, sy] = sh.from(x, y);
      const j = (sy * r.w + sx) * 4;
      const ok = sx >= 0 && sx < r.w && sy >= 0 && sy < r.h && src[j + 3] >= 128 && !inPoly(sh.poly, sx + 0.5, sy + 0.5);
      // the plate behind the shield sits in its shadow
      data[i] = ok ? src[j] * 0.78 : 62;
      data[i + 1] = ok ? src[j + 1] * 0.74 : 46;
      data[i + 2] = ok ? src[j + 2] * 0.8 : 58;
    }
  return { ...r, data };
}

/** Test/dispose hook. */
export function releaseFoeArt() {
  raws.clear();
  loading = null;
}

const OUTLINE = [14, 8, 24];
const RIM_TOP = [255, 214, 236];
const RIM_BACK = [255, 140, 200];
/** The edge light on a lifted near-black body: cool moonlight, brighter than the rose rim. */
const RIM_COOL = [196, 208, 255];
/** Cutouts too dark to read with the rose rim alone (lifted and given the cool edge). */
export const liftOf = (name: string) => name.startsWith('crow');

/**
 * Faction palettes (review iter 2, #9: every foe read gold-brown under the warm stage light): each sim foe look gets a
 * tone pass on its plain colours and its own rim light, so the factions read apart on every district: monks
 * porcelain white on deep violet, acolytes lilac, templars gold plate on red, hounds cold iron with red eyes, glass
 * saints in jewel tones, brutes bronze and red. Fodder and props keep the rose rim.
 */
type Tone = { top: readonly number[]; back: readonly number[]; f?: (c: number[]) => void };
const luma = (c: readonly number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const satur = (c: readonly number[]) => {
  const mx = Math.max(c[0], c[1], c[2]);
  return mx > 0 ? (mx - Math.min(c[0], c[1], c[2])) / mx : 0;
};
function chroma(c: number[], k: number) {
  const L = luma(c);
  for (let i = 0; i < 3; i++) c[i] = L + (c[i] - L) * k;
}
function toward(c: number[], t: readonly number[], k: number) {
  for (let i = 0; i < 3; i++) c[i] += (t[i] - c[i]) * k;
}
const red = (c: readonly number[]) => c[0] > c[1] + 55 && c[0] > c[2] + 35 && c[0] > 90;
const violet = (c: readonly number[]) => c[2] > c[1] + 12 && c[0] > c[1] - 4;
export const TONES: Record<string, Tone> = {
  monk: {
    top: [238, 232, 255],
    back: [196, 172, 255],
    f: (c) => {
      const L = luma(c);
      if (violet(c) && satur(c) > 0.2) {
        // the hood and stole: deep violet
        chroma(c, 1.4);
        c[2] += 10;
        return;
      }
      if (red(c)) return;
      // the tan robe and mask to porcelain: near-neutral, cool shadows, bright cream highlights
      toward(c, [L * 1.02 + 30, L * 0.98 + 26, L * 1.04 + 40], 0.8);
    },
  },
  acolyte: {
    top: [232, 204, 255],
    back: [206, 160, 255],
    f: (c) => {
      if (red(c)) return;
      // robe, hood and skin all to lilac smoke: lighter and lilac through, so it never reads as a second monk
      const L = luma(c);
      toward(c, [L * 1.0 + 40, L * 0.84 + 24, L * 1.12 + 62], 0.62);
    },
  },
  knight: {
    top: [255, 238, 180],
    back: [255, 176, 120],
    f: (c) => {
      if (red(c)) chroma(c, 1.35);
      else if (c[0] > c[2] + 40 && c[1] > c[2] + 18) chroma(c, 1.12);
    },
  },
  hound: {
    top: [198, 212, 255],
    back: [150, 172, 236],
    f: (c) => {
      if (red(c)) {
        chroma(c, 1.5);
        c[0] += 30;
        return;
      }
      chroma(c, 0.35); // cold iron
      c[0] -= 5;
      c[2] += 12;
    },
  },
  wraith: { top: [180, 242, 255], back: [156, 204, 255], f: (c) => chroma(c, 1.3) },
  brute: {
    top: [255, 210, 152],
    back: [255, 146, 112],
    f: (c) => {
      if (red(c)) chroma(c, 1.35);
      else if (c[0] > c[2] + 40) {
        // gold to bronze: less yellow, deeper
        c[1] *= 0.84;
        c[2] *= 0.78;
      }
    },
  },
};
export const toneOf = (name: string): Tone | undefined => TONES[name.split('-')[0]];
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
  name = '',
): { data: Uint8ClampedArray; w: number; h: number; ax: number; ay: number } {
  const lift = liftOf(name);
  const tone = toneOf(name);
  const px = [0, 0, 0];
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
      if (mode === 'flash') {
        // the victim's own silhouette lit white (one or two frames), its darkest features kept as a pale lilac so
        // it reads as that body, never a blob; the ink outline stays dark
        const L = R * 0.3 + G * 0.59 + B * 0.11;
        [R, G, B] = L < 58 ? [192, 176, 226] : [255, 251, 244];
      }
      else if (mode === 'hurt') {
        // the hold after the white frame: washed toward a hot pink, values and detail kept (a fully bleached
        // gold knight read as a white blob for the whole hold)
        R = 255 - (255 - R) * 0.66;
        G = 214 - (255 - G) * 0.78;
        B = 226 - (255 - B) * 0.74;
      } else if (mode === 'plain') {
        // value separation: a touch more internal contrast and a little darker overall, so the rim and ink edge
        // carry the silhouette on mid-lilac haze (review iter 1, #9: gold brutes blurred into the sky)
        R = 122 + (R - 128) * 1.16;
        G = 120 + (G - 128) * 1.16;
        B = 124 + (B - 128) * 1.12;
        if (lift) {
          // a near-black body (the crow) is lifted to a cool slate so its feathers read on a dark stage
          R = 40 + R * 1.1;
          G = 40 + G * 1.12;
          B = 58 + B * 1.2;
        }
        if (tone?.f) {
          px[0] = R;
          px[1] = G;
          px[2] = B;
          tone.f(px);
          [R, G, B] = px;
        }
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
  // rim light: stained-glass rose from above and behind (sprites face +x), so dark iron still reads on violet;
  // the edges facing away (underside, front) sink into a shadow line inside the ink, so the outline reads 2 px thick
  // on the dark side
  if (mode !== 'flash' && mode !== 'hurt')
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = (y * W + x) * 4;
        if (o[k + 3] !== 255) continue;
        const top = o[k - W * 4 + 3] === 0,
          back = o[k - 4 + 3] === 0;
        if (!top && !back) {
          if (mode === 'plain' && (o[k + W * 4 + 3] === 0 || o[k + 4 + 3] === 0)) {
            o[k] *= 0.6;
            o[k + 1] *= 0.56;
            o[k + 2] *= 0.66;
          }
          continue;
        }
        const m = lift ? (back ? 0.72 : 0.6) : back ? 0.5 : 0.32;
        const R = lift ? RIM_COOL : tone && mode === 'plain' ? (back ? tone.back : tone.top) : back ? RIM_BACK : RIM_TOP;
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
        o[k] = OUTLINE[0];
        o[k + 1] = OUTLINE[1];
        o[k + 2] = OUTLINE[2];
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
