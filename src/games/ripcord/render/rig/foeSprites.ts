// RIPCORD v3 Bestiary: the sprite cache. Pose frames, hit-flash frames, cleaved halves and pre-rotated gore pieces
// are rasterised once per stage scale (`u`) into small canvases and reused. Bounded; `releaseFoeSprites()` frees all.
import { BIT_R, paintBit, type Bit } from './foeBits';
import { paintFoe, type Look, type Pose } from './foeKinds';
import { isBig, LINE, rawArt, relit, resample, splitRGBA, type ArtMode } from './foeArt';
import { M, Pix } from './foePix';
import { partsOf } from './foeParts';

export type Sprite = { c: HTMLCanvasElement; ax: number; ay: number; w: number; h: number };
export type Half = Sprite & { /** spin pivot (pixel centroid) in sprite px */ px: number; py: number };

const MAX = 1600;
const cache = new Map<string, Sprite | Half>();
const ROT = 16;

/** Make room in a full cache: the oldest `n` go. */
function trim(m: Map<string, unknown>, n: number) {
  for (const k of m.keys()) {
    m.delete(k);
    if (--n <= 0) break;
  }
}
function remember<T extends Sprite>(key: string, s: T): T {
  if (cache.size >= MAX) trim(cache, 120);
  cache.set(key, s);
  return s;
}
/** The whole scale a sprite is cut at. The cache holds several scales at once (v6: the fine sprite layer's foes and the
 *  stage's skyline Temple share a frame), every key starts with it, and the size bound evicts the oldest. */
const check = (u: number) => Math.round(u);
const allyMap = (m: number) => (m === M.eye || m === M.ink || m === M.lead || m === 0 ? m : M.gold);

/** One pose frame of a look at stage scale `u`. `flash` = the white hit frame; `ally` = freed gold allies. */
export function foeSprite(look: Look, o: Pose, u: number, flash = false, ally = false): Sprite {
  const r = check(u);
  const key = `${r}|${look}|${o.anim}|${o.f}|${o.armor ? 1 : 0}|${o.id % 3}|${flash ? 1 : 0}|${ally ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = paintFoe(look, o, r);
  return remember(key, { c: canvasRGBA(p.finish(flash, ally ? allyMap : undefined), p.w, p.h), ax: p.ax, ay: p.ay, w: p.w, h: p.h });
}

/**
 * The two halves of a cleaved foe: the death pose cut through its torso at `angle` (sprite space, radians, 0 =
 * horizontal; quantised to 16 steps). side 1 = the half the cut normal points into (the upper/front half).
 */
export function foeHalf(look: Look, o: Pose, u: number, angle: number, midY: number, side: 1 | -1, face: number = M.blood): Half {
  const r = check(u);
  const q = Math.round((angle / Math.PI) * 8) & 15;
  const key = `${r}|H|${look}|${o.armor ? 1 : 0}|${o.id % 3}|${q}|${side}|${face}`;
  const hit = cache.get(key) as Half | undefined;
  if (hit) return hit;
  const p = paintFoe(look, o, r);
  const a = (q / 8) * Math.PI;
  // normal of a line at angle a (y down): (sin a, -cos a) points "up" for a = 0
  const nx = Math.sin(a),
    ny = -Math.cos(a);
  const s = p.split(nx, ny, p.ax, p.ay - midY * r, side, face);
  return remember(key, { c: canvasRGBA(s.pix.finish(), p.w, p.h), ax: p.ax, ay: p.ay, w: p.w, h: p.h, px: s.px, py: s.py });
}

/** A gore piece pre-rotated to the nearest of 16 angles. */
export function bitSprite(bit: Bit, u: number, a: number, v = 0): Sprite {
  const r = check(u);
  const q = ((Math.round((a / (Math.PI * 2)) * ROT) % ROT) + ROT) % ROT;
  const key = `${r}|B|${bit}|${q}|${v % 5}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const half = Math.ceil(BIT_R[bit] * r * 1.45) + 2;
  const p = new Pix(half * 2, half * 2, half, half, r);
  paintBit(p, bit, (q / ROT) * Math.PI * 2, v);
  return remember(key, { c: canvasRGBA(p.finish(), p.w, p.h), ax: half, ay: half, w: p.w, h: p.h });
}

export function releaseFoeSprites(): void {
  cache.clear();
  rs.clear();
}
export const foeSpriteCount = () => cache.size;

// ---------- cutout art (foeArt.ts) ----------
function canvasRGBA(data: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return c;
}

/** A cutout with its ink outline (alpha 254) in another colour. */
function lined(r: ReturnType<typeof resample>, c: readonly number[]): ReturnType<typeof resample> {
  const data = r.data.slice();
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 254) continue;
    data[i - 3] = c[0];
    data[i - 2] = c[1];
    data[i - 1] = c[2];
  }
  return { ...r, data };
}

/** One resample per cutout, mode and scale (parts, halves and the whole body share it). */
const rs = new Map<string, ReturnType<typeof resample>>();
function resampled(name: string, raw: NonNullable<ReturnType<typeof rawArt>>, u: number, mode: ArtMode): ReturnType<typeof resample> {
  const key = `${Math.round(u)}|${name}|${mode}`;
  let r = rs.get(key);
  if (!r) {
    if (rs.size > 400) trim(rs, 60);
    r =
      mode === 'foe' || mode === 'ready'
        ? lined(resampled(name, raw, u, 'plain'), LINE[mode])
        : (mode === 'tint' || mode === 'edge') && isBig(name)
          ? relit(resampled(name, raw, u, 'plain'), mode) // (a giant is too big to cut again in the frame it is hit)
          : resample(raw, u / raw.ref, mode, true, name);
    rs.set(key, r);
  }
  return r;
}

/** A cutout body/part at stage scale (null until the art has loaded). */
export function artSprite(name: string, u: number, mode: ArtMode = 'plain'): Sprite | null {
  const raw = rawArt(name);
  if (!raw) return null;
  const key = `${check(u)}|A|${name}|${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = resampled(name, raw, u, mode);
  return remember(key, { c: canvasRGBA(r.data, r.w, r.h), ax: r.ax, ay: r.ay, w: r.w, h: r.h });
}

/** One cleaved half of a cutout (cut through the feet-relative height midY at sprite angle `angle`). */
export function artHalf(name: string, u: number, angle: number, midY: number, side: 1 | -1, oil: boolean): Half | null {
  const raw = rawArt(name);
  if (!raw) return null;
  const q = Math.round((angle / Math.PI) * 8) & 15;
  const key = `${check(u)}|AH|${name}|${q}|${side}|${oil ? 1 : 0}`;
  const hit = cache.get(key) as Half | undefined;
  if (hit) return hit;
  const r = resampled(name, raw, u, 'plain');
  const a = (q / 8) * Math.PI;
  const s = splitRGBA(r.data, r.w, r.h, r.ax, r.ay - midY * u, Math.sin(a), -Math.cos(a), side, oil);
  return remember(key, { c: canvasRGBA(s.data, r.w, r.h), ax: r.ax, ay: r.ay, w: r.w, h: r.h, px: s.px, py: s.py });
}

/** A cutout gore part pre-rotated (nearest-neighbour) to the nearest of 16 angles. */
export function artBit(name: string, u: number, a: number): Sprite | null {
  const raw = rawArt(name);
  if (!raw) return null;
  const q = ((Math.round((a / (Math.PI * 2)) * ROT) % ROT) + ROT) % ROT;
  const key = `${check(u)}|AB|${name}|${q}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const base = artSprite(name, u)!;
  const R = Math.ceil(Math.hypot(base.w, base.h) / 2) + 1;
  const c = document.createElement('canvas');
  c.width = c.height = R * 2;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.translate(R, R);
  g.rotate((q / ROT) * Math.PI * 2);
  g.drawImage(base.c, -Math.round(base.w / 2), -Math.round(base.h / 2));
  return remember(key, { c, ax: R, ay: R, w: R * 2, h: R * 2 });
}

// ---------- cutout parts (foeParts.ts) ----------
export type PartSprite = Sprite & {
  /** joint and centroid in sprite px (the sprite is the whole cutout's frame: parts share one anchor) */
  jx: number;
  jy: number;
  cx: number;
  cy: number;
};
const STUMP = [
  [[255, 48, 84], [196, 22, 60], [120, 8, 38]],
  [[44, 36, 64], [28, 22, 40], [16, 12, 26]],
] as const;
/**
 * One puppet part of a cutout at stage scale: the whole cutout resampled (rim, outline) and masked to this part, so
 * assembled parts tile with no seams. `cut`: a loose piece, its seam painted as a bloody (or oily) stump.
 */
export function partSprite(name: string, i: number, u: number, mode: ArtMode = 'plain', cut = false, oil = false): PartSprite | null {
  const raw = rawArt(name);
  const parts = partsOf(name, raw);
  if (!raw || !parts || !parts[i]) return null;
  const key = `${check(u)}|P|${name}|${i}|${mode}|${cut ? (oil ? 2 : 1) : 0}`;
  const hit = cache.get(key) as PartSprite | undefined;
  if (hit) return hit;
  const scale = u / raw.ref;
  const r = resampled(name, raw, u, mode);
  const { w: W, h: H } = r;
  const pad = 1;
  const p = parts[i];
  const own = (ox: number, oy: number, k: number) => {
    const sx = Math.min(raw.w - 1, Math.max(0, Math.floor((ox - pad + 0.5) / scale))),
      sy = Math.min(raw.h - 1, Math.max(0, Math.floor((oy - pad + 0.5) / scale)));
    return parts[k].data[(sy * raw.w + sx) * 4 + 3] >= 128;
  };
  const mine = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (r.data[(y * W + x) * 4 + 3] === 255 && own(x, y, i)) mine[y * W + x] = 1;
  const o = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const a = r.data[k * 4 + 3];
      let keep = mine[k] === 1;
      if (!keep && a === 254) {
        // the ink outline goes with every part it borders
        for (let dy = -1; dy <= 1 && !keep; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx,
              yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H && mine[yy * W + xx]) {
              keep = true;
              break;
            }
          }
      }
      if (!keep) continue;
      o.set(r.data.subarray(k * 4, k * 4 + 4), k * 4);
    }
  if (cut) {
    // the stump: part pixels next to another part's pixels, two bands deep, then an ink edge outside them
    const face = STUMP[oil ? 1 : 0];
    const seam = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = y * W + x;
        if (!mine[k]) continue;
        for (const j of [k - 1, k + 1, k - W, k + W])
          if (!mine[j] && r.data[j * 4 + 3] === 255) {
            seam[k] = 1;
            o[j * 4] = 60;
            o[j * 4 + 1] = 4;
            o[j * 4 + 2] = 20;
            o[j * 4 + 3] = 254;
          }
      }
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = y * W + x;
        if (!mine[k]) continue;
        const d = seam[k] ? 0 : seam[k - 1] || seam[k + 1] || seam[k - W] || seam[k + W] ? 1 : -1;
        if (d < 0) continue;
        const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        const c = !oil && hsh % 7 === 0 ? [255, 214, 106] : face[d === 0 ? 0 : 1 + (hsh % 2)];
        o[k * 4] = c[0];
        o[k * 4 + 1] = c[1];
        o[k * 4 + 2] = c[2];
      }
  }
  const s: PartSprite = {
    c: canvasRGBA(o, W, H),
    ax: r.ax,
    ay: r.ay,
    w: W,
    h: H,
    jx: p.jx * scale + pad,
    jy: p.jy * scale + pad,
    cx: p.cx * scale + pad,
    cy: p.cy * scale + pad,
  };
  return remember(key, s);
}
/** The puppet parts of a cutout (null when it has none or the art is not loaded). */
export const artParts = (name: string) => partsOf(name, rawArt(name));
