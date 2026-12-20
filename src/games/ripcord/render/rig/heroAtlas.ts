// RIPCORD v4 hero cutout sprites (owner: Blade). The atlas (tools/ripcord-art/hero.py) holds every part at MASTER px per
// world unit with soft alpha: the canon body (hood and skull mask, coat, coat tails, sleeves, skeletal legs) and the
// swords (the cleaver and the four soul forms, the Maw in three jaw states). Each part is rotated at master resolution, box-filtered down to the stage's `u` art px per
// unit, thresholded to hard pixel-art edges and snapped to the hero palette, once per (part, angle bucket, shade), and
// cached as plain pixels the compositor blits. Renderer-only (canvas).
import heroUrl from './art/hero.png';
import meta from './art/hero.json';

export type PartName = keyof typeof meta.parts;
export type Sprite = { w: number; h: number; /** pivot position inside the sprite (art px, fractional) */ ox: number; oy: number; px: Uint32Array };
/** 0 near (lit), 1 far (in shadow, pushed back), 2 the coat's crimson lining (its inner layer: the black turned to the
 *  lining ramp band for band, so the inside of the coat shows as one red mass under the dark outer layer). */
export type Shade = 0 | 1 | 2;

const TAU = Math.PI * 2;
/** Every sword sprite: the resting cleaver and the soul forms (render/rig/heroBlade.ts picks one per frame). */
export const SWORDS = ['sword', 'swordMaw0', 'swordMaw1', 'swordMaw2', 'swordBlood', 'swordVolt', 'swordSiren'] as const;
export type SwordPart = (typeof SWORDS)[number];
const isSword = (n: string): n is SwordPart => (SWORDS as readonly string[]).includes(n);
/** The body and the resting cleaver: what `warm()` builds up front (forms warm on first use, `warmPart`). */
const BODY = (Object.keys(meta.parts) as PartName[]).filter((n) => !isSword(n) || n === 'sword');
/** Angle buckets per part: the long swords need fine steps. */
const BUCKETS: Partial<Record<PartName, number>> = { tailA: 48, tailB: 48 };
const SWORD_BUCKETS = 192;
const DEFAULT_BUCKETS = 64;
/** The rotation pivot of each part (the joint it hangs from). */
const pivotOf = (n: PartName) => (isSword(n) ? 'grip' : n === 'torso' ? 'hip' : n === 'hood' ? 'neck' : n.startsWith('tail') ? 'root' : 'a');
/** Alpha kept as opaque after the box filter (a little under half keeps tatters, spikes and chain links). */
const ALPHA_CUT = 0.42;

type Part = { rect: number[]; pivots: Record<string, number[]> };
const parts = meta.parts as Record<PartName, Part>;
const INDEX = new Map(Object.keys(parts).map((k, i) => [k as PartName, i]));
/** Sprite caches kept for this many art scales (the run camera steps u by one on big leaps and back). */
const KEEP_SCALES = 4;

/** Rest direction of a limb (from its pivot 'a' to 'b'), so the rig can rotate it onto a bone. */
export function restAngle(name: PartName): number {
  const p = parts[name].pivots;
  if (p.a && p.b) return Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]);
  if (name === 'hood') return Math.atan2(p.tip[1] - p.neck[1], p.tip[0] - p.neck[0]);
  if (isSword(name)) return 0;
  if (name === 'torso') return Math.atan2(p.neck[1] - p.hip[1], p.neck[0] - p.hip[0]);
  if (name === 'tailA' || name === 'tailB') return Math.atan2(p.end[1] - p.root[1], p.end[0] - p.root[0]);
  return 0;
}

function hex(c: string): [number, number, number] {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
export const pack = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

export class HeroAtlas {
  private img: HTMLImageElement | ImageBitmap | null = null;
  private loading: Promise<void> | null = null;
  private master = meta.master;
  private caches = new Map<number, Map<number, Sprite>>();
  private cache = new Map<number, Sprite>();
  private pal: Array<[number, number, number]> = meta.palette.map(hex);
  private near = new Map<number, number>();
  private far: number[] = [];
  private lining: number[] = [];
  private work: { c: HTMLCanvasElement | OffscreenCanvas; g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;
  u = 0;

  constructor() {
    // Far-side parts: each colour one band down its own material's ramp (two for the pale bone), so the far limbs sit
    // back without changing material (a muddy average never turns into the glow marker or the eyes).
    const ramps = meta.ramps as Record<string, string[]>;
    const at = (h: string) => meta.palette.indexOf(h);
    this.far = this.pal.map((_, i) => i);
    for (const [m, ramp] of Object.entries(ramps)) ramp.forEach((h, b) => (this.far[at(h)] = at(ramp[Math.max(0, b - (m === 'bone' ? 2 : 1))])));
    // Lining: coat and iron bands take the crimson band of the same rank (the top band one step down: the inside of
    // the coat is never the brightest red); everything else goes to the far shade.
    this.lining = this.far.slice();
    for (const m of ['coat', 'iron']) ramps[m].forEach((h, b) => (this.lining[at(h)] = at(ramps.lining[Math.min(2, b)])));
    for (const h of ramps.lining) this.lining[at(h)] = at(h);
  }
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
      im.src = heroUrl;
    });
    return this.loading;
  }
  /** Switch art scale. Sprites are cached per scale, and the last few scales stay cached (zoom steps). */
  setU(u: number) {
    const r = Math.round(u * 2) / 2;
    if (r === this.u) return;
    this.u = r;
    let c = this.caches.get(r);
    if (!c) {
      c = new Map();
      this.caches.set(r, c);
      for (const k of this.caches.keys()) if (this.caches.size > KEEP_SCALES && k !== r) this.caches.delete(k);
    } else {
      // Most recently used last (Map keeps insertion order).
      this.caches.delete(r);
      this.caches.set(r, c);
    }
    this.cache = c;
  }
  /** Sprites built at the current scale out of the full set `warm()` builds. */
  get warmed() {
    return this.cache.size >= this.total;
  }
  private get total() {
    let n = 0;
    for (const name of BODY) n += this.buckets(name) * (name.startsWith('tail') ? 2 : name.startsWith('arm') || name.startsWith('leg') ? 2 : 1);
    return n;
  }
  buckets(name: PartName) {
    return isSword(name) ? SWORD_BUCKETS : (BUCKETS[name] ?? DEFAULT_BUCKETS);
  }
  /** The sprite of a part rotated by `angle` (radians from its rest orientation). */
  sprite(name: PartName, angle: number, shade: Shade = 0): Sprite | null {
    if (!this.img || !this.u) return null;
    const n = this.buckets(name);
    const b = ((Math.round((angle / TAU) * n) % n) + n) % n;
    const id = (INDEX.get(name)! * 256 + b) * 3 + shade;
    let s = this.cache.get(id);
    if (!s) {
      s = this.build(name, (b / n) * TAU, shade);
      this.cache.set(id, s);
    }
    return s;
  }
  /** Pre-build every bucket of the body and the resting cleaver (time-sliced by the caller: yields after each
   *  sprite). Limbs draw near and far (shaded); the coat tails draw their lining (inner) and outer layers. */
  *warm(): Generator<void> {
    for (const name of BODY) yield* this.warmPart(name);
  }
  /** Every bucket of one part (a sword form warms this way when the hand first takes it). */
  *warmPart(name: PartName): Generator<void> {
    const shades: Shade[] = name.startsWith('arm') || name.startsWith('leg') ? [0, 1] : name.startsWith('tail') ? [0, 2] : [0];
    for (const shade of shades)
      for (let b = 0; b < this.buckets(name); b++) {
        this.sprite(name, (b / this.buckets(name)) * TAU, shade);
        yield;
      }
  }
  /** Whether every bucket of `name` is built at the current scale. */
  has(name: PartName) {
    const n = this.buckets(name);
    const base = INDEX.get(name)! * 256;
    for (let b = 0; b < n; b += Math.max(1, n >> 3)) if (!this.cache.has((base + b) * 3)) return false;
    return true;
  }

  private nearestIndex(r: number, g: number, b: number) {
    let best = 0,
      d = Infinity;
    for (let i = 0; i < this.pal.length; i++) {
      const p = this.pal[i];
      // weighted RGB distance (green matters most to the eye)
      const e = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2;
      if (e < d) {
        d = e;
        best = i;
      }
    }
    return best;
  }
  private snap(r: number, g: number, b: number, shade: Shade) {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let i = this.near.get(key);
    if (i === undefined) {
      i = this.nearestIndex(r, g, b);
      this.near.set(key, i);
    }
    const p = this.pal[shade === 1 ? this.far[i] : shade === 2 ? this.lining[i] : i];
    return pack(p[0], p[1], p[2]);
  }
  private canvas(w: number, h: number) {
    if (!this.work || this.work.c.width < w || this.work.c.height < h) {
      const W = Math.max(w, this.work?.c.width ?? 0, 64),
        H = Math.max(h, this.work?.c.height ?? 0, 64);
      const c: HTMLCanvasElement | OffscreenCanvas =
        typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
      const g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      this.work = { c, g };
    }
    return this.work;
  }
  private build(name: PartName, angle: number, shade: Shade): Sprite {
    const part = parts[name];
    const [rx, ry, rw, rh] = part.rect;
    const pv = part.pivots[pivotOf(name)];
    const c = Math.cos(angle),
      s = Math.sin(angle);
    // Rotated box around the pivot at master scale.
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [cx, cy] of [[-pv[0], -pv[1]], [rw - pv[0], -pv[1]], [-pv[0], rh - pv[1]], [rw - pv[0], rh - pv[1]]]) {
      const x = cx * c - cy * s,
        y = cx * s + cy * c;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const f = this.master / this.u; // master px per art px
    // Master canvas sized to whole art pixels so the box filter tiles it exactly.
    const W = Math.ceil((x1 - x0) / f) + 2,
      H = Math.ceil((y1 - y0) / f) + 2;
    const mw = Math.ceil(W * f),
      mh = Math.ceil(H * f);
    const ox = (-x0 + f) / f,
      oy = (-y0 + f) / f;
    const { g } = this.canvas(mw, mh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, mw, mh);
    g.imageSmoothingEnabled = true;
    g.setTransform(c, s, -s, c, ox * f, oy * f);
    g.drawImage(this.img!, rx, ry, rw, rh, -pv[0], -pv[1], rw, rh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const src = g.getImageData(0, 0, mw, mh).data;
    const px = new Uint32Array(W * H);
    // Area (box) filter with fractional coverage, premultiplied.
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
        px[ty * W + tx] = this.snap(r / a, gg / a, b / a, shade);
      }
    }
    return { w: W, h: H, ox, oy, px };
  }
}
