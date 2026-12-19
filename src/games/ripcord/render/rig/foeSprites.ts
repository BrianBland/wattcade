// RIPCORD v3 Bestiary: the sprite cache. Pose frames, hit-flash frames, cleaved halves and pre-rotated gore pieces
// are rasterised once per stage scale (`u`) into small canvases and reused. Bounded; `releaseFoeSprites()` frees all.
import { BIT_R, paintBit, type Bit } from './foeBits';
import { paintFoe, type Look, type Pose } from './foeKinds';
import { rawArt, resample, splitRGBA } from './foeArt';
import { M, Pix } from './foePix';

export type Sprite = { c: HTMLCanvasElement; ax: number; ay: number; w: number; h: number };
export type Half = Sprite & { /** spin pivot (pixel centroid) in sprite px */ px: number; py: number };

const MAX = 1600;
const cache = new Map<string, Sprite | Half>();
let scale = 0;
const ROT = 16;

function canvasOf(p: Pix, rgba: Uint8ClampedArray): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = p.w;
  c.height = p.h;
  const g = c.getContext('2d')!;
  g.putImageData(new ImageData(rgba as unknown as Uint8ClampedArray<ArrayBuffer>, p.w, p.h), 0, 0);
  return c;
}
function remember<T extends Sprite>(key: string, s: T): T {
  if (cache.size >= MAX) {
    let n = 0;
    for (const k of cache.keys()) {
      cache.delete(k);
      if (++n >= 120) break;
    }
  }
  cache.set(key, s);
  return s;
}
function check(u: number) {
  const r = Math.round(u);
  if (r !== scale) {
    cache.clear();
    scale = r;
  }
  return r;
}
const allyMap = (m: number) => (m === M.eye || m === M.ink || m === M.lead || m === 0 ? m : M.gold);

/** One pose frame of a look at stage scale `u`. `flash` = the white hit frame; `ally` = freed gold allies. */
export function foeSprite(look: Look, o: Pose, u: number, flash = false, ally = false): Sprite {
  const r = check(u);
  const key = `${look}|${o.anim}|${o.f}|${o.armor ? 1 : 0}|${o.id % 3}|${flash ? 1 : 0}|${ally ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = paintFoe(look, o, r);
  return remember(key, { c: canvasOf(p, p.finish(flash, ally ? allyMap : undefined)), ax: p.ax, ay: p.ay, w: p.w, h: p.h });
}

/**
 * The two halves of a cleaved foe: the death pose cut through its torso at `angle` (sprite space, radians, 0 =
 * horizontal; quantised to 16 steps). side 1 = the half the cut normal points into (the upper/front half).
 */
export function foeHalf(look: Look, o: Pose, u: number, angle: number, midY: number, side: 1 | -1, face: number = M.blood): Half {
  const r = check(u);
  const q = Math.round((angle / Math.PI) * 8) & 15;
  const key = `H|${look}|${o.armor ? 1 : 0}|${o.id % 3}|${q}|${side}|${face}`;
  const hit = cache.get(key) as Half | undefined;
  if (hit) return hit;
  const p = paintFoe(look, o, r);
  const a = (q / 8) * Math.PI;
  // normal of a line at angle a (y down): (sin a, -cos a) points "up" for a = 0
  const nx = Math.sin(a),
    ny = -Math.cos(a);
  const s = p.split(nx, ny, p.ax, p.ay - midY * r, side, face);
  return remember(key, { c: canvasOf(s.pix, s.pix.finish()), ax: p.ax, ay: p.ay, w: p.w, h: p.h, px: s.px, py: s.py });
}

/** A gore piece pre-rotated to the nearest of 16 angles. */
export function bitSprite(bit: Bit, u: number, a: number, v = 0): Sprite {
  const r = check(u);
  const q = ((Math.round((a / (Math.PI * 2)) * ROT) % ROT) + ROT) % ROT;
  const key = `B|${bit}|${q}|${v % 5}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const half = Math.ceil(BIT_R[bit] * r * 1.45) + 2;
  const p = new Pix(half * 2, half * 2, half, half, r);
  paintBit(p, bit, (q / ROT) * Math.PI * 2, v);
  return remember(key, { c: canvasOf(p, p.finish()), ax: half, ay: half, w: p.w, h: p.h });
}

export function releaseFoeSprites(): void {
  cache.clear();
  scale = 0;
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

/** A cutout body/part at stage scale (null until the art has loaded). `ax` may be overridden (frame alignment). */
export function artSprite(name: string, u: number, mode: 'plain' | 'flash' | 'ally' = 'plain'): Sprite | null {
  const raw = rawArt(name);
  if (!raw) return null;
  check(u);
  const key = `A|${name}|${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = resample(raw, u / raw.ref, mode);
  return remember(key, { c: canvasRGBA(r.data, r.w, r.h), ax: r.ax, ay: r.ay, w: r.w, h: r.h });
}

/** One cleaved half of a cutout (cut through the feet-relative height midY at sprite angle `angle`). */
export function artHalf(name: string, u: number, angle: number, midY: number, side: 1 | -1, oil: boolean): Half | null {
  const raw = rawArt(name);
  if (!raw) return null;
  check(u);
  const q = Math.round((angle / Math.PI) * 8) & 15;
  const key = `AH|${name}|${q}|${side}|${oil ? 1 : 0}`;
  const hit = cache.get(key) as Half | undefined;
  if (hit) return hit;
  const r = resample(raw, u / raw.ref, 'plain');
  const a = (q / 8) * Math.PI;
  const s = splitRGBA(r.data, r.w, r.h, r.ax, r.ay - midY * u, Math.sin(a), -Math.cos(a), side, oil);
  return remember(key, { c: canvasRGBA(s.data, r.w, r.h), ax: r.ax, ay: r.ay, w: r.w, h: r.h, px: s.px, py: s.py });
}

/** A cutout gore part pre-rotated (nearest-neighbour) to the nearest of 16 angles. */
export function artBit(name: string, u: number, a: number): Sprite | null {
  const raw = rawArt(name);
  if (!raw) return null;
  check(u);
  const q = ((Math.round((a / (Math.PI * 2)) * ROT) % ROT) + ROT) % ROT;
  const key = `AB|${name}|${q}`;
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
