// RIPCORD v4 hero compositor (owner: Blade): poses the skeleton, steps the secondary motion, blits the cutout sprites
// into a small pixel buffer in depth order, adds the pixel-art smear, paints the soul glow on the blade (heroBlade.ts),
// outlines and rim-lights the silhouette, and draws the result into the low-res stage at whole art pixels. Sparks and
// impact puffs go straight to the stage.
import type { HeroPose, RunFrame, Strike } from '../run/types';
import { heroPhase } from '../run/strikes';
import { HeroAnimator, RIG, near, solve, type Skeleton, type StrikeForm, type StrikeView } from './heroPose';
import { HeroAtlas, pack, restAngle, type PartName, type Shade, type Sprite } from './heroAtlas';
import { BLADE_FX_ID, BladeAnim, GLOW_ID, SOUL_RGB, bladeInput, soulsOf } from './heroBlade';
import { HeroSecondary } from './heroSecondary';
import { drawFx, fxAtlas, type FxName, type FxPivot } from './fxAtlas';
import heroMeta from './art/hero.json';
import { HERO_DRAW } from '../run/tune';
import { HERO_LOOK_KEY, MJ_SCALE, blitMj, composeMj, heroLookFrom, mjAtlas, mjDensity, stampMj, type HeroLook } from './heroMj';

type G = CanvasRenderingContext2D;
/** Run sets these: motion scale (reduced motion → 0), the key light's direction (screen, toward the light) and the
 *  warm gold of the rim it puts on his lit edge. */
export const rigOptions: {
  motion: number;
  light: [number, number];
  rim: readonly [number, number, number];
  /** The deck's soul tease (the name is the v3 halo's): the blade's glow and its bright bevel lean toward `c` by `k`
   *  (0..1), so a crawling reel shows on the sword. */
  haloTint: { c: readonly [number, number, number]; k: number } | null;
  /** Bump to light the next glow segment of the blade for a moment (one per rune the deck shows). */
  haloTick: number;
  /** v7: 'mj' draws Astra's painted parts (heroMj.ts) instead of the canon pixel sprite (`?hero=mj`, off by default). */
  look: HeroLook;
} = { motion: 1, light: [-0.7, -0.7], rim: [255, 196, 104], haloTint: null, haloTick: 0, look: initialLook() };

function initialLook(): HeroLook {
  try {
    let stored: string | null = null;
    try {
      stored = globalThis.localStorage?.getItem(HERO_LOOK_KEY) ?? null;
    } catch {
      stored = null;
    }
    const r = heroLookFrom(globalThis.location?.search ?? '', stored);
    try {
      if (r.store === null) globalThis.localStorage?.removeItem(HERO_LOOK_KEY);
      else if (r.store) globalThis.localStorage?.setItem(HERO_LOOK_KEY, r.store);
    } catch {
      /* storage blocked: the query alone decides */
    }
    return r.look;
  } catch {
    return 'canon';
  }
}
/** Where the hero's hood was drawn last frame, in stage pixels, and a focus radius (for a painter that wants to cut
 *  haze around him or aim a focal light; nobody should draw a glow disc on him: review iter 2, #6). */
export const heroFocus = { x: 0, y: 0, r: 0 };

const atlas = new HeroAtlas();
const sec = new HeroSecondary();
const INK = pack(13, 8, 22);
const SMEAR_ID = 200;
const SOUL: Record<string, readonly [number, number, number]> = SOUL_RGB;
/** Plain steel smears take a warm ivory-gold (the hero's trim), never a flat cream. */
const SMEAR_BASE: [number, number, number] = [242, 200, 120];

const anim = new HeroAnimator();
const blade = new BladeAnim();
/** The id the sword's sprite is blitted with (its glow pixels become GLOW_ID). */
const SWORD_ID = 10;
let st = { lastT: -1, impactId: -1, scrapeX: 0, move: '', air: false, haloTick: -1, landed: false };

/** Short-lived FX sprites in the secondary sim's world space (they stay put while the hero runs on). */
type Puff = { name: FxName; x: number; y: number; at: number; life: number; scale: number; angle: number; pivot: FxPivot };
const puffs: Puff[] = [];
function puff(name: FxName, at: readonly [number, number], life: number, scale: number, angle = 0, pivot: FxPivot = 'c') {
  if (puffs.length >= 24) puffs.shift();
  puffs.push({ name, x: at[0], y: at[1], at: sec.shown, life, scale, angle, pivot });
}

/** Load the atlas and pre-build every sprite at `u` art px per unit, a slice per macrotask (call from ready()). */
export async function heroReady(u = 36): Promise<void> {
  await Promise.all([atlas.load(), fxAtlas.load(), rigOptions.look === 'mj' ? mjAtlas.load() : null]);
  if (!atlas.ready) return;
  await warmAt(u, 6);
}

const warming = new Set<number>();
/** Build every sprite at scale `u` in `sliceMs` slices between frames (no-op if already built or underway). */
async function warmAt(u: number, sliceMs: number): Promise<void> {
  const key = Math.round(u * 2) / 2;
  if (warming.has(key)) return;
  warming.add(key);
  try {
    for (;;) {
      // Re-select the scale each slice: drawing at another u in between switches the atlas.
      const was = atlas.u;
      atlas.setU(key);
      if (atlas.warmed) return;
      const it = atlas.warm();
      const t0 = performance.now();
      while (performance.now() - t0 < sliceMs && !it.next().done);
      if (was) atlas.setU(was);
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    warming.delete(key);
  }
}

/** Build every bucket of one sword form at `u` in the background (the first time the hand takes that form). */
const warmingPart = new Set<string>();
async function warmPart(u: number, name: PartName): Promise<void> {
  const key = `${Math.round(u * 2) / 2}:${name}`;
  if (warmingPart.has(key)) return;
  warmingPart.add(key);
  try {
    const it = atlas.warmPart(name);
    for (let done = false; !done; ) {
      const was = atlas.u;
      atlas.setU(u);
      const t0 = performance.now();
      while (performance.now() - t0 < 3) if (it.next().done) {
        done = true;
        break;
      }
      if (was) atlas.setU(was);
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    warmingPart.delete(key);
  }
}
const dripColour = (): [number, number, number] => [SOUL_RGB.Blood[0], SOUL_RGB.Blood[1], SOUL_RGB.Blood[2]];

/** Rig coordinates are in hero heights about his feet; the stage draws him HERO_DRAW world units tall. */
let feet: [number, number] = [0, 0];
const toWorld = (x: number, yUp: number): [number, number] => [feet[0] + (x - feet[0]) * HERO_DRAW, feet[1] + (yUp - feet[1]) * HERO_DRAW];
/** World point (x, y up) where the rig's spine chain ends as of the last drawn frame (Rite hangs the kill chain on it). */
export function heroChainTip(): [number, number] | null {
  const r = sec.chain;
  return r.n ? toWorld(r.x[r.n - 1], -r.y[r.n - 1]) : null;
}
/** The blade as of the last drawn frame, world (x, y up): grip and tip, and the frame time (Rite casts from it). */
const bladeAt = { grip: [0, 0] as [number, number], tip: [0, 0] as [number, number], t: -Infinity };
export function heroBlade(): Readonly<typeof bladeAt> | null {
  return Number.isFinite(bladeAt.t) ? bladeAt : null;
}

/** The last drawn frame's place (the Afterimage stamps him from it). */
const last = { t: -Infinity, x: 0, y: 0, face: 1, X0: 0, Y0: 0, mj: false };
/** A flat silhouette of the hero as last drawn: `c` holds it in rig px (box at X0, Y0 from his feet, mirrored when
 *  `face` < 0), at world feet (x, y) and frame time `t`. */
export type HeroStamp = { c: HTMLCanvasElement | OffscreenCanvas; x: number; y: number; face: number; X0: number; Y0: number; t: number; /** canvas px per rig px (the painted hero's is the screen density) */ scale?: number };
/** Stamp the last drawn frame as one flat `fill` colour with an `edge` rim (the Afterimage's afterimages: his own
 *  silhouette at his scale); null before a frame is drawn or without a canvas (node). */
export function heroStamp(fill: readonly [number, number, number], edge: readonly [number, number, number]): HeroStamp | null {
  if (last.mj) {
    const s = Number.isFinite(last.t) ? stampMj(fill, edge) : null;
    return s && { c: s.c, x: last.x, y: last.y, face: last.face, X0: s.X0, Y0: s.Y0, t: last.t, scale: s.scale };
  }
  if (!Number.isFinite(last.t) || !BW || !BH || (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined')) return null;
  const w = BW,
    h = BH;
  const im = new ImageData(w, h);
  const o = new Uint32Array(im.data.buffer);
  const F = pack(fill[0], fill[1], fill[2]),
    E = pack(edge[0], edge[1], edge[2]),
    EYE = pack(255, 250, 240);
  // his body and blade only: no smear, sparks or blade FX (ids ≥ SMEAR_ID), no ripcord (4)
  const on = (i: number) => buf[i] !== 0 && ids[i] < SMEAR_ID && ids[i] !== 4;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!on(i)) continue;
      const rim = !x || !y || x === w - 1 || y === h - 1 || !on(i - 1) || !on(i + 1) || !on(i - w) || !on(i + w);
      o[i] = MAT.get(buf[i]) === 'eye' ? EYE : rim ? E : F;
    }
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  (c.getContext('2d') as CanvasRenderingContext2D).putImageData(im, 0, 0);
  return { c, x: last.x, y: last.y, face: last.face, X0: last.X0, Y0: last.Y0, t: last.t };
}
/** Where and when the hero was last drawn (world feet), else null. */
export function heroLast(): { x: number; y: number; t: number } | null {
  return Number.isFinite(last.t) ? last : null;
}

/** Forget secondary motion (a new run, a teleport). */
export function resetHero() {
  sec.reset();
  anim.reset();
  blade.reset();
  bladeAt.t = -Infinity;
  last.t = -Infinity;
  puffs.length = 0;
  st = { lastT: -1, impactId: -1, scrapeX: 0, move: '', air: false, haloTick: -1, landed: false };
}

// ---------- the pixel buffer ----------
let buf = new Uint32Array(0);
let ids = new Uint8Array(0);
let BW = 0,
  BH = 0,
  X0 = 0,
  Y0 = 0;
let out: HTMLCanvasElement | OffscreenCanvas | null = null;
let og: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
let img: ImageData | null = null;
let imgPx = new Uint32Array(0);

type Placed = { s: Sprite; x: number; y: number; id: number };
const list: Placed[] = [];

function alloc(w: number, h: number) {
  if (w * h > buf.length) {
    buf = new Uint32Array(w * h);
    ids = new Uint8Array(w * h);
  } else {
    buf.fill(0, 0, w * h);
    ids.fill(0, 0, w * h);
  }
  BW = w;
  BH = h;
  if (!out || out.width < w || out.height < h) {
    const W = Math.max(w, out?.width ?? 0),
      H = Math.max(h, out?.height ?? 0);
    out = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    og = out.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  }
  // Grow-only: the image is reused every frame (a fresh ImageData per frame size churned the GC into spikes).
  if (!img || img.width < w || img.height < h) {
    img = new ImageData(Math.max(w, img?.width ?? 0, 64), Math.max(h, img?.height ?? 0, 64));
    imgPx = new Uint32Array(img.data.buffer);
  }
}

function blit(p: Placed) {
  const { s, id } = p;
  const x0 = p.x - X0,
    y0 = p.y - Y0;
  for (let y = 0; y < s.h; y++) {
    const by = y0 + y;
    if (by < 0 || by >= BH) continue;
    let o = y * s.w;
    let bo = by * BW + x0;
    for (let x = 0; x < s.w; x++, o++, bo++) {
      const c = s.px[o];
      if (!c) continue;
      const bx = x0 + x;
      if (bx < 0 || bx >= BW) continue;
      buf[bo] = c;
      ids[bo] = id;
    }
  }
}

/** When set, `plot` draws there instead of the buffer (the painted hero draws the smear, chain and blade FX straight
 *  onto its canvas). */
let plotTo: ((x: number, y: number, c: number, id: number) => void) | null = null;
function plot(x: number, y: number, c: number, id: number) {
  if (plotTo) return plotTo(x, y, c, id);
  const bx = x - X0,
    by = y - Y0;
  if (bx < 0 || by < 0 || bx >= BW || by >= BH) return;
  buf[by * BW + bx] = c;
  ids[by * BW + bx] = id;
}

const lerp3 = (a: readonly [number, number, number], b: readonly [number, number, number], k: number) =>
  pack(Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k));

/**
 * The pixel-art smear (review iter 3, #6 and #7): a stepped crescent, never a clean vector arc, sized by the victim.
 * The leading part is a solid band whose thickness grows toward the blade in 1 px steps every few px of arc (so the
 * inner edge is a staircase), with a 1 px hot outer edge and a 1 px dim inner edge; the trailing part breaks into
 * concentric 1 px streaks, the outer ones longest. A fodder flick (`size` ≈ 0.3) is a short thin stroke; full
 * crescents are for real foes, growing with weight and victim size. A kick's smear is two short streaks along the
 * boot's arc.
 */
function smear(sk: Skeleton, u: number, grounded: boolean) {
  const sm = sk.smear;
  if (!sm) return;
  const tint = sm.soul ? SOUL[sm.soul] : SMEAR_BASE;
  const hot = pack(255, 250, 232),
    body = pack(tint[0], tint[1], tint[2]),
    dim = lerp3(tint, [168, 92, 52], 0.5);
  const size = Math.max(0.2, Math.min(1.2, sm.size));
  if (sm.style === 'kick') {
    // The boot's last stretch of arc round the hip: two short hard streaks, hot at the boot.
    const hx = sk.hipN[0] * u,
      hy = sk.hipN[1] * u;
    const ax = sk.ankleN[0] * u - hx,
      ay = sk.ankleN[1] * u - hy;
    const R = Math.hypot(ax, ay) + 0.06 * u;
    const end = Math.atan2(ay, ax);
    for (const [dr, len, c] of [[0, 0.75, body], [-2, 0.45, dim]] as const)
      for (let d = 0; d < len; d += 0.6 / R) {
        const th = end - d;
        const x = Math.round(hx + Math.cos(th) * (R + dr)),
          y = Math.round(hy + Math.sin(th) * (R + dr));
        if (grounded && y > 0) continue;
        plot(x, y, d < 0.14 ? hot : c, SMEAR_ID);
      }
    return;
  }
  const L = (RIG.blade + 0.05) * u;
  if (sm.style === 'streak') {
    // Thrust: straight speed streaks along the blade, more and longer for a bigger target; hot at the tip end, the
    // outer streaks shorter.
    const c = Math.cos(sm.to),
      s = Math.sin(sm.to);
    const gx = sk.grip[0] * u,
      gy = sk.grip[1] * u;
    const offs = size < 0.5 ? [-2, 1] : size < 0.85 ? [-3, 0, 3] : [-4, -2, 0, 2, 4];
    for (const off of offs) {
      const len = L * (0.35 + 0.45 * size) * (1 - Math.abs(off) * 0.09);
      const start = L * 0.92 - len;
      for (let d = start; d < L * 0.95; d += 1) {
        const x = Math.round(gx + c * d - s * off),
          y = Math.round(gy + s * d + c * off);
        if (grounded && y > 0) continue;
        plot(x, y, d > L * 0.8 ? hot : d < start + len * 0.35 || Math.abs(off) > 2 ? dim : body, SMEAR_ID);
      }
    }
    return;
  }
  const maxSpan = 0.5 + 1.3 * size;
  const span = Math.min(maxSpan, Math.abs(sm.to - sm.from));
  if (span < 0.05) return;
  const dir = sm.to >= sm.from ? 1 : -1;
  // The smear always ends at the blade; a long travel only keeps its last stretch.
  const from = sm.to - dir * span;
  const thick = (0.1 + 0.3 * size) * (sm.weight >= 3 ? 1.1 : sm.weight === 2 ? 1 : 0.85);
  const ell = sm.style === 'ellipse';
  const cx = ell ? (sk.hip[0] + 0.12) * u : sk.grip[0] * u,
    cy = ell ? (sk.hip[1] + 0.02) * u : sk.grip[1] * u;
  const rx = ell ? L * 0.92 : L,
    ry = ell ? L * 0.3 : L;
  const R = Math.max(rx, ry);
  const outer = R * 1.02;
  const thickPx = Math.max(2, thick * R);
  const arcLen = span * R;
  // The trailing share that frays into strands, and the arc length of one thickness step.
  const tail = arcLen * 0.4;
  const stepPx = Math.max(2, Math.round(arcLen / Math.max(3, thickPx)));
  // Mid-turn the buffer is drawn narrowed about the hip (and mirrored past edge-on); pre-distort the ring so it
  // lands on screen as a true ellipse in the front-facing frame (turnX: buffer column → that frame's column).
  const ea = turnX(sk, u, cx - rx - 2),
    eb = turnX(sk, u, cx + rx + 2);
  const x0 = Math.floor(Math.min(ea, eb)),
    x1 = Math.ceil(Math.max(ea, eb)),
    y0 = Math.floor(cy - ry - 2),
    y1 = Math.ceil(cy + ry + 2);
  for (let y = y0; y <= y1; y++) {
    if (grounded && y > 0) continue;
    for (let x = x0; x <= x1; x++) {
      const nx = (turnX(sk, u, x + 0.5, true) - cx) / rx,
        ny = (y + 0.5 - cy) / ry;
      const rp = Math.hypot(nx, ny) * R;
      if (rp > outer || rp < outer - thickPx - 1) continue;
      let d = ((Math.atan2(ny, nx) - from) * dir) % (Math.PI * 2);
      if (d < 0) d += Math.PI * 2;
      if (d > span) continue;
      const along = d * R; // px from the trailing end
      const depth = Math.floor(outer - rp); // px rows in from the outer edge
      // A crescent: thickness tapers from the blade to 1 px at the tail in steps every few px of arc, so the inner
      // edge is a staircase.
      const f = Math.min(1, (Math.floor(along / stepPx) * stepPx + stepPx) / arcLen);
      const w = Math.max(1, Math.round(thickPx * f ** 0.85));
      if (depth >= w) continue;
      if (along < tail) {
        // The tail frays into 2 px strands with 1 px gaps, the inner strands ending first.
        if (depth % 3 === 2) continue;
        const strand = Math.floor(depth / 3);
        if (along < tail * Math.min(0.9, strand * 0.4)) continue;
        plot(x, y, strand === 0 && depth === 0 ? body : dim, SMEAR_ID);
        continue;
      }
      // Three stepped tone bands across the band: a hot outer edge (wider toward the blade), the tint, a dim inside.
      const hotRows = along > tail * 1.4 ? Math.max(1, Math.floor(w * 0.22)) : 0;
      const c = along > arcLen - 2 || depth < hotRows ? hot : w >= 3 && depth >= Math.ceil(w * 0.68) ? dim : body;
      plot(x, y, c, SMEAR_ID);
    }
  }
}

/** Materials by palette colour (hero.json `ramps`): the rim and bounce passes treat the dark coat, the crimson lining
 *  and the bone mask differently from metal; the eyes and the glow are light sources and take neither. */
type Mat = 'bone' | 'coat' | 'lining' | 'iron' | 'steel' | 'hazard' | 'glow' | 'eye';
const MAT = new Map<number, Mat>();
for (const [m, ramp] of Object.entries(heroMeta.ramps as Record<Mat, string[]>))
  for (const h of ramp) {
    const c = pack(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
    if (!MAT.has(c)) MAT.set(c, m as Mat);
  }
/** The crimson bounce on the coat's shadow edge (the lining catching light round the front of the coat). */
const BOUNCE: [number, number, number] = [200, 34, 58];
/** Dark materials take the warm rim two pixels deep so the near-black coat keeps an edge on any stage. */
const DARK = new Set<Mat | undefined>(['coat', 'iron', 'lining']);
/** The hood's id (its bone mask keeps its pale value: no rim, the brightest thing on him). */
const HOOD_ID = 11;

/** At or above this many art px per hero height (the v6 fine sprite layer) the rim runs three pixels deep and the
 *  outline on his lit side takes the rim colour (a light edge that holds him against a busy, dark city). */
const FINE_U = 72;
/** The rim light by district (v6, review #9): the complement of the district's key, so he never melts into it. */
const RIM: Record<string, readonly [number, number, number]> = {
  bellyard: [255, 196, 104],
  kennel: [255, 178, 96],
  market: [116, 236, 228],
  foundry: [128, 222, 255],
  ossuary: [150, 232, 214],
  cathedral: [255, 222, 150],
  daybreak: [255, 204, 128],
};
export const heroRimFor = (district: string): readonly [number, number, number] => RIM[district] ?? RIM.bellyard;
/** A landed blow (v6, review #4): the flash on him (never the foe), the red edge through the stagger, the dimmed blade. */
const HURT_RED: [number, number, number] = [255, 46, 58];
const HURT_EDGE: [number, number, number] = [178, 14, 38];
const HURT_FLASH_S = 0.1;

/** Outline the silhouette in ink and rim-light it: a tight edge light from the key, never a glow disc behind him.
 *  Glowing blade pixels are outlined in their soul's deep colour (`glowEdge`), so the lit blade reads at 3 m. */
function finish(glowEdge: number, u: number) {
  const [lx, ly] = rigOptions.light;
  const rdx = Math.sign(Math.round(lx * 1.4)),
    rdy = Math.sign(Math.round(ly * 1.4));
  const rim = rigOptions.rim;
  const fine = u >= FINE_U;
  const deep = fine ? 3 : 2;
  const W = BW,
    H = BH;
  const step = rdy * W + rdx;
  const open = (j: number) => !buf[j] || ids[j] >= SMEAR_ID;
  const mix = (c: number, t: readonly number[], k: number) =>
    pack(((c & 255) * (1 - k) + t[0] * k) | 0, (((c >> 8) & 255) * (1 - k) + t[1] * k) | 0, (((c >> 16) & 255) * (1 - k) + t[2] * k) | 0);
  // Rim: lit edges warm toward the key (the dark coat, iron and lining `deep` pixels deep, so the near-black body keeps
  // an edge on a dark stage); the coat's shadow edge catches a crimson bounce, other shadow edges darken a touch.
  const RIM_K = fine ? [0, 0.62, 0.34, 0.16] : [0, 0.58, 0.22, 0];
  for (let y = 3; y < H - 3; y++)
    for (let x = 3; x < W - 3; x++) {
      const i = y * W + x;
      const c = buf[i];
      if (!c || ids[i] >= SMEAR_ID || ids[i] === GLOW_ID) continue;
      const m = MAT.get(c);
      if (m === 'eye' || m === 'glow' || (ids[i] === HOOD_ID && m === 'bone')) continue;
      let d = 0;
      for (let j = 1; j <= deep; j++)
        if (open(i + j * step)) {
          d = j;
          break;
        }
      const dark = !buf[i - step];
      if (!d && !dark) continue;
      if (d === 1) buf[i] = mix(c, rim, DARK.has(m) ? RIM_K[1] : 0.45);
      else if (d > 1) {
        if (DARK.has(m) && (m === 'coat' || fine)) buf[i] = mix(c, rim, RIM_K[d]);
      } else if (m === 'coat') buf[i] = mix(c, BOUNCE, 0.42);
      else if (m !== 'lining') buf[i] = pack(((c & 255) * 0.72) | 0, (((c >> 8) & 255) * 0.68) | 0, (((c >> 16) & 255) * 0.78) | 0);
    }
  // Outline (written to a second pass so it never thickens itself): ink round everything but the smear and the form's
  // overlay; the soul's deep colour next to glowing blade pixels; on the fine layer, the rim colour on his lit side.
  const mark = ids; // reuse: 255 = outline, 253 = glowing outline, 252 = lit outline
  const edge = mix(pack(rim[0], rim[1], rim[2]), [255, 250, 236], 0.25);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (buf[i]) continue;
      const solid = (j: number) => buf[j] !== 0 && ids[j] < SMEAR_ID;
      const l = x > 0 && solid(i - 1),
        r = x < W - 1 && solid(i + 1),
        u = y > 0 && solid(i - W),
        d = y < H - 1 && solid(i + W);
      if (!(l || r || u || d)) continue;
      const g = (l && ids[i - 1] === GLOW_ID) || (r && ids[i + 1] === GLOW_ID) || (u && ids[i - W] === GLOW_ID) || (d && ids[i + W] === GLOW_ID);
      // lit side: the body lies away from the key (light up-left → body to the right of or below this pixel)
      const lit = fine && ((rdx < 0 ? r : rdx > 0 ? l : false) || (rdy < 0 ? d : rdy > 0 ? u : false));
      mark[i] = g ? 253 : lit ? 252 : 254;
    }
  for (let i = 0; i < W * H; i++)
    if (mark[i] >= 252 && mark[i] < 255) {
      buf[i] = mark[i] === 253 ? glowEdge : mark[i] === 252 ? edge : INK;
      mark[i] = 255;
    }
}

/** A landed blow on him: a red flash over his body for the first frames (motion only), then a red edge through the
 *  stagger, and the blade's light dimmed. `k` 1 → 0 through the stagger, `flash` 0..1. */
function hurtPass(k: number, flash: number) {
  if (k <= 0) return;
  const mix = (c: number, t: readonly number[], a: number) =>
    pack(((c & 255) * (1 - a) + t[0] * a) | 0, (((c >> 8) & 255) * (1 - a) + t[1] * a) | 0, (((c >> 16) & 255) * (1 - a) + t[2] * a) | 0);
  const dim = 0.5 * k;
  for (let i = 0, n = BW * BH; i < n; i++) {
    const c = buf[i];
    if (!c) continue;
    const id = ids[i];
    if (id === 255) buf[i] = mix(c, flash > 0 ? [96, 0, 16] : HURT_EDGE, flash > 0 ? 0.9 : 0.85 * Math.min(1, k * 1.6));
    else if (id >= SMEAR_ID || id === 4) continue;
    else if (MAT.get(c) === 'eye') continue;
    else if (flash > 0) buf[i] = mix(c, HURT_RED, 0.72 * flash);
    else if (id === GLOW_ID) buf[i] = pack(((c & 255) * (1 - dim)) | 0, (((c >> 8) & 255) * (1 - dim)) | 0, (((c >> 16) & 255) * (1 - dim)) | 0);
  }
}

/** The hero for one frame, feet at the origin of `g` (art px, y down), facing +x. */
export function drawHeroRig(g: G, hero: HeroPose, strikes: readonly Strike[], frame: RunFrame, u: number): void {
  const uRig = u;
  if (!atlas.ready) {
    void atlas.load();
    return;
  }
  atlas.setU(u);
  // Not warmed at this scale (no heroReady, or a camera zoom step): build the rest in the background; what this
  // frame needs is built on demand.
  if (!atlas.warmed) void warmAt(u, 3);
  const t = frame.t;
  const motion = rigOptions.motion;
  if (t < st.lastT - 1e-6 || t - st.lastT > 1) resetHero();
  const ph = heroPhase(strikes, t, motion);
  // The planner's hints ride on its strikes (run/strikes.ts PlannedStrike): a fodder kick or flick, the victim's size.
  const hint = ph ? (ph.strike as Strike & { form?: StrikeForm; size?: number }) : null;
  const phase: StrikeView | null = ph ? { ...ph, form: hint!.form, size: hint!.size } : null;
  let sk = anim.frame(hero, phase, t);
  // The blade's form and glow (the transform beat runs on the shown clock, so it holds in hitstop).
  blade.step(sec.shown, bladeInput);
  const beat = blade.beat(sec.shown);
  if (beat >= 0 && !phase) {
    // Transform flourish: free hands raise the blade upright beside him while it burns and changes, then settle.
    const k = Math.sin(Math.PI * Math.min(1, beat * 1.15)) * 0.85;
    const p = sk.pose;
    sk = solve(hero, { ...p, sword: p.sword + (near(-Math.PI / 2 - 0.35, p.sword) - p.sword) * k, gX: p.gX + (0.13 - p.gX) * k, gY: p.gY + (0.02 - p.gY) * k, hands: p.hands + (1 - p.hands) * k }, null, 0, sk.face);
  }
  // (a landed blow throws him back without turning him round)
  const face = (hero.vx < -1 && hero.slop?.kind !== 'hurt' ? -1 : 1) * sk.face;
  const striking = phase ? (phase.part === 'recover' ? 1 - phase.k : 1) : 0;
  sec.step(t, hero, sk, face, frame.freeze > 0, striking);
  st.lastT = t;
  const hanged = hero.slop?.kind === 'hanged' ? hero.slop.k : 0;
  if (hanged > 0) {
    // The hanged beat: his own crimson ripcord runs taut straight up from his back into the dark.
    const r = sec.chain;
    const [ax, ay] = HeroSecondary.world(hero, face, sk.chainRoot);
    for (let i = 0; i < r.n; i++) {
      r.x[i] = r.px[i] = ax + Math.sin(i * 1.7) * 0.004;
      r.y[i] = r.py[i] = ay - r.seg * 1.6 * i;
    }
  }
  if (rigOptions.haloTick !== st.haloTick) {
    if (st.haloTick >= 0) blade.tick(sec.shown);
    st.haloTick = rigOptions.haloTick;
  }

  // Impact: sparks and blood fly once per strike at contact, from where the blade meets the victim.
  if (phase && phase.part !== 'wind' && st.impactId !== phase.strike.id) {
    st.impactId = phase.strike.id;
    const s = phase.strike;
    // No impact on air: a swing whose victims are all gone by contact (a spell or a hound got there first) only
    // smears. The boss and a cast with no victim keep their own sparks below.
    const landed = !s.victims.length || s.victims.some((id) => frame.foes.some((f) => f.id === id && (f.reaction !== 'dead' || f.reactionS < 0.12)));
    if (landed) impact(s);
  }
  function impact(s: Strike) {
    // A kick lands at the boot; a blade where it meets the victim.
    const kick = phase?.form === 'kick';
    const reach = Math.min(RIG.blade * 0.8, (s.reach ?? 2) - sk.grip[0]);
    const cx = kick ? sk.ankleN[0] + 0.06 : sk.grip[0] + Math.cos(sk.sword) * reach,
      cy = kick ? sk.ankleN[1] : Math.min(-0.05, sk.grip[1] + Math.sin(sk.sword) * reach);
    const [wx, wy] = HeroSecondary.world(hero, face, [cx, cy]);
    const dirW = face > 0 ? -(s.dir ?? 0) : Math.PI + (s.dir ?? 0);
    // Sized by the victim: a rat or an urn gets a pinch of sparks, a brute the full spray (review iter 3, #7).
    const size = Math.max(0.3, Math.min(1.2, phase?.size ?? sk.smear?.size ?? 0.7));
    sec.burst(wx, wy, Math.round((3 + s.weight * 3) * size), dirW, 1.6, (4 + s.weight * 2.5) * (0.5 + 0.5 * size), pack(255, 236, 170), 0.26 + 0.06 * s.weight);
    if (!kick) sec.burst(wx, wy, Math.round((2 + s.weight * 2) * size), dirW, 0.9, 3 + s.weight * 2, pack(255, 48, 84), 0.4);
    // Sprite FX: a spark spray on a blow with no foe under it (the boss, an empty cast); a struck foe throws its own
    // impact sparks (the gore layer). Never the big atlas star: its thin rays read as a targeting reticle at this
    // size. A cut across a real kill (none on fodder: its own death is the payoff), dust where a heavy blade bites.
    if (motion >= 0.5 && !s.victims.length) puff('sparks2', [wx, wy], 0.12 + 0.03 * s.weight, 0.26 + 0.08 * s.weight, -(s.dir ?? 0));
    if (s.dead?.length && size >= 0.5 && !kick) {
      const travel = sk.smear ? Math.sign(sk.smear.to - sk.smear.from) || 1 : 1;
      puff(s.weight >= 3 ? 'slash3' : s.weight === 2 ? 'slash2' : 'slash1', [wx, wy], 0.1, (0.55 + 0.1 * s.weight) * Math.min(1, size), sk.sword + travel * Math.PI * 0.5);
    }
    if (s.weight >= 2 && sk.scrape) puff('dust1', HeroSecondary.world(hero, face, [sk.tip[0] * 0.85 + sk.grip[0] * 0.15, 0]), 0.4, 0.3 + 0.1 * s.weight, 0, 'b');
    // The planted front foot stamps a puff of dust on a heavy grounded blow.
    if (s.weight >= 2 && sk.plant > 0.5 && hero.grounded) puff('dust3', HeroSecondary.world(hero, face, [sk.ankleN[0] + 0.04, 0]), 0.32, 0.3, 0, 'b');
  }
  // Landings kick up dust (and a ring on a hard landing).
  if (hero.move !== st.move) {
    if (st.air && hero.grounded && (hero.move === 'land' || hero.move === 'roll' || hero.move === 'run' || hero.move === 'sprint')) {
      const hard = hero.move === 'land';
      puff(hard ? 'dust2' : 'dust3', HeroSecondary.world(hero, face, [0.05, 0]), 0.38, hard ? 0.5 : 0.38, 0, 'b');
      if (hard && motion >= 0.5) puff('ring', HeroSecondary.world(hero, face, [0.02, -0.04]), 0.22, 0.42);
    }
    st.move = hero.move;
  }
  st.air = !hero.grounded;
  // A grounded blade scraping the floor throws sparks behind it.
  if (sk.scrape && hero.grounded) {
    const moved = Math.abs(hero.x - st.scrapeX);
    if (moved > 0.18 || (phase && phase.part === 'follow')) {
      st.scrapeX = hero.x;
      const [wx, wy] = HeroSecondary.world(hero, face, [sk.tip[0], -0.02]);
      sec.burst(wx, wy, 2, face > 0 ? -2.4 : -0.7, 0.9, 2.5 + Math.abs(hero.vx) * 0.15, pack(255, 200, 110), 0.25);
    }
  }

  // ---- place sprites in depth order ----
  const local = (x: number, y: number): [number, number] => [(x - hero.x) * face, y + hero.y];
  const ropeAngle = (r: { x: Float64Array; y: Float64Array }, i: number, j: number) => {
    const [ax, ay] = local(r.x[i], r.y[i]);
    const [bx, by] = local(r.x[j], r.y[j]);
    return { at: [ax, ay] as [number, number], a: Math.atan2(by - ay, bx - ax) };
  };
  // The transform beat shudders the burning blade (not under reduced motion).
  const shudder = beat >= 0 && beat < 0.45 && motion > 0 ? Math.sin(sec.shown * 90) * 0.05 * motion : 0;
  const swordA = sk.sword + sec.sword * (1 - striking) + shudder;
  const swordPart = blade.part(sec.shown, phase);
  const hk = hero.slop?.kind === 'hurt' ? hero.slop.k : 0;
  const hurtFlash = hk > 0 && hero.move === 'fall' && motion > 0 ? Math.max(0, 1 - hero.moveS / HURT_FLASH_S) : 0;
  const death = (frame as { death?: { phase: string; silhouette: number } }).death;
  const back = death?.phase === 'respawn' ? death.silhouette : 0;
  const gripPx: [number, number] = [0, 0];
  const Lpx = RIG.blade * u;
  const tease = rigOptions.haloTint;
  const drip = (along: number) => {
    const [wx, wy] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade * along, sk.grip[1] + Math.sin(swordA) * RIG.blade * along + 0.04]);
    sec.burst(wx, wy, 1, Math.PI / 2, 0.3, 0.6, pack(...dripColour()), 0.5);
  };
  // v7 painted hero (`?hero=mj`): Astra's parts in full colour on their own canvas; the canon sprite until it loads.
  const mjOn = rigOptions.look === 'mj' && (mjAtlas.ready || (void mjAtlas.load(), false)) && composeMjFrame();
  function composeMjFrame(): boolean {
    // (drawn MJ_SCALE larger about his feet: blade, smear and FX with him, so they stay on his hands)
    const u = uRig * MJ_SCALE;
    const sm = sk.smear;
    const art = !!sm && (sm.style === 'arc' || sm.style === 'ellipse');
    const span = sm ? Math.abs(sm.to - sm.from) : 0;
    // The chain, a thrust's or kick's pixel streaks and the form's arcs and rings draw straight onto the canvas at
    // whole art pixels (S device px each).
    const css = new Map<number, string>();
    const plotter = (pg: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, S: number, X0d: number, Y0d: number) => (x: number, y: number, c: number) => {
      let s = css.get(c);
      if (!s) css.set(c, (s = `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`));
      pg.fillStyle = s;
      pg.fillRect(x * S - X0d, y * S - Y0d, S, S);
    };
    const S = mjDensity(g.getTransform().a);
    let x0 = Math.min(sk.grip[0], sk.tip[0]) - 0.5,
      y0 = Math.min(sk.grip[1], sk.tip[1]) - 0.5,
      x1 = Math.max(sk.grip[0], sk.tip[0]) + 0.5,
      y1 = Math.max(sk.grip[1], sk.tip[1]) + 0.5;
    for (let i = 0; i < sec.chain.n; i++) {
      const [cx, cy] = local(sec.chain.x[i], sec.chain.y[i]);
      x0 = Math.min(x0, cx - 0.05);
      x1 = Math.max(x1, cx + 0.05);
      y0 = Math.min(y0, cy - 0.05);
      y1 = Math.max(y1, cy + 0.05);
    }
    if (sm && !art) {
      const R = RIG.blade + 0.15;
      x0 = Math.min(x0, sk.grip[0] - R, sk.hip[0] - 0.6);
      x1 = Math.max(x1, sk.grip[0] + R, sk.hip[0] + 0.6);
      y0 = Math.min(y0, sk.grip[1] - R);
      y1 = Math.max(y1, sk.grip[1] + R);
    }
    const run = (pg: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, R: number, X0d: number, Y0d: number, f: () => void) => {
      plotTo = plotter(pg, R / u, X0d, Y0d);
      try {
        f();
      } finally {
        plotTo = null;
      }
    };
    return composeMj(
      {
        sk,
        grounded: hero.grounded,
        extra: {
          tail: ropeAngle(sec.cape, 0, 4).a,
          lining: ropeAngle(sec.capeIn, 0, 4).a,
          swordA,
          sword: swordPart,
          smear: art && span > 0.05 ? Math.min(1, span / 0.6) * (0.4 + 0.45 * Math.min(1, sm!.size)) : 0,
          smearDir: sm && sm.to < sm.from ? -1 : 1,
        },
        u,
        also: [x0, y0, x1, y1],
        blade,
        now: sec.shown,
        tease,
        rim: rigOptions.rim,
        light: rigOptions.light,
        hurt: hk,
        flash: hurtFlash,
        dark: Math.min(1, Math.max(hanged * 1.4, back)),
        layers: {
          under: (pg, R, X0d, Y0d) => run(pg, R, X0d, Y0d, () => chainPixels(local, u)),
          smear: sm && !art ? (pg, R, X0d, Y0d) => run(pg, R, X0d, Y0d, () => smear(sk, u, hero.grounded)) : undefined,
          over: (pg, R, X0d, Y0d) =>
            run(pg, R, X0d, Y0d, () => blade.overlay((x, y, c, id) => plot(x, y, c, id), [sk.grip[0] * u, sk.grip[1] * u], swordA, Lpx, sec.shown, motion, drip)),
        },
      },
      S,
    );
  }
  if (!mjOn) {
    list.length = 0;
    const P = (name: PartName, angle: number, at: readonly [number, number], shade: Shade, id: number) => {
      const s = atlas.sprite(name, angle, shade);
      if (s) list.push({ s, x: Math.round(at[0] * u - s.ox), y: Math.round(at[1] * u - s.oy), id });
    };
    const bone = (name: PartName, a: readonly [number, number], b: readonly [number, number], shade: Shade, id: number) =>
      P(name, Math.atan2(b[1] - a[1], b[0] - a[0]) - restAngle(name), a, shade, id);
    // coat tails: the inner layer in its crimson lining, then the black outer layer, two segments each
    {
      const c1 = ropeAngle(sec.capeIn, 0, 3),
        c2 = ropeAngle(sec.capeIn, 2, 5);
      P('tailB', c2.a - restAngle('tailB'), c2.at, 2, 2);
      P('tailA', c1.a - restAngle('tailA'), c1.at, 2, 2);
      const o1 = ropeAngle(sec.cape, 0, 3),
        o2 = ropeAngle(sec.cape, 3, 6);
      P('tailB', o2.a - restAngle('tailB'), o2.at, 0, 3);
      P('tailA', o1.a - restAngle('tailA'), o1.at, 0, 3);
    }
    const chainAt = list.length;
    // A blade pointing back (carried on the shoulder, dragged, wound up overhead) passes behind his body and hood; a
    // blade swung forward is in front. The near hand holds it either way (drawn last).
    if (!atlas.has(swordPart)) void warmPart(u, swordPart);
    const behind = Math.cos(swordA) < -0.1;
    let swordAt = -1;
    const sword = () => {
      swordAt = list.length;
      P(swordPart, swordA, sk.grip, 0, SWORD_ID);
    };
    if (behind) sword();
    bone('armU', sk.shoulderF, sk.elbowF, 1, 5);
    bone('armF', sk.elbowF, sk.handF, 1, 5);
    bone('legU', sk.hipF, sk.kneeF, 1, 6);
    bone('legL', sk.kneeF, sk.ankleF, 1, 6);
    P('torso', sk.torsoRot, sk.hip, 0, 7);
    bone('legU', sk.hipN, sk.kneeN, 0, 8);
    bone('legL', sk.kneeN, sk.ankleN, 0, 8);
    if (!behind) sword();
    P('hood', sk.headRot + sec.hood, sk.head, 0, HOOD_ID);
    bone('armU', sk.shoulderN, sk.elbowN, 0, 12);
    bone('armF', sk.elbowN, sk.handN, 0, 12);

    // ---- bounds (sprites, smear, chain, sparks stay outside) ----
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (const p of list) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + p.s.w);
      y1 = Math.max(y1, p.y + p.s.h);
    }
    if (sk.smear) {
      const R = (RIG.blade + 0.1) * u;
      const ea = turnX(sk, u, sk.grip[0] * u - R),
        eb = turnX(sk, u, sk.grip[0] * u + R);
      x0 = Math.min(x0, Math.floor(Math.min(ea, eb)));
      x1 = Math.max(x1, Math.ceil(Math.max(ea, eb)));
      y0 = Math.min(y0, Math.floor(sk.grip[1] * u - R));
      y1 = Math.max(y1, Math.ceil(Math.max(sk.grip[1], sk.hip[1]) * u + R));
    }
    for (let i = 0; i < sec.chain.n; i++) {
      const [cx, cy] = local(sec.chain.x[i], sec.chain.y[i]);
      x0 = Math.min(x0, Math.floor(cx * u) - 2);
      x1 = Math.max(x1, Math.ceil(cx * u) + 2);
      y0 = Math.min(y0, Math.floor(cy * u) - 2);
      y1 = Math.max(y1, Math.ceil(cy * u) + 2);
    }
    X0 = x0 - 2;
    Y0 = y0 - 2;
    alloc(Math.min(1024, x1 - x0 + 4), Math.min(1024, y1 - y0 + 4));

    // ---- composite ----
    for (let i = 0; i < list.length; i++) {
      if (i === chainAt) chainPixels(local, u);
      if (i === swordAt) smear(sk, u, hero.grounded);
      const p = list[i];
      if (p.id === SWORD_ID && hero.grounded) blitClipped(p, 1);
      else blit(p);
    }
    // The soul glow on the blade, then the form's overlay (arcs, rings) and its drips.
    gripPx[0] = sk.grip[0] * u - X0;
    gripPx[1] = sk.grip[1] * u - Y0;
    blade.recolour(buf, ids, BW, BH, SWORD_ID, gripPx, swordA, Lpx, sec.shown, tease);
    blade.overlay((x, y, c, id) => plot(x + X0, y + Y0, c, id), gripPx, swordA, Lpx, sec.shown, motion, drip);
  }
  if (blade.swapped) {
    // The swap: a burst of the new form's colours off the blade.
    const souls = blade.form ? soulsOf(blade.form) : [];
    for (let j = 0; j < 5; j++) {
      const along = 0.2 + j * 0.18;
      const [wx, wy] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade * along, sk.grip[1] + Math.sin(swordA) * RIG.blade * along]);
      const c = souls.length ? SOUL_RGB[souls[j % souls.length]] : ([220, 220, 230] as const);
      sec.burst(wx, wy, motion > 0 ? 3 : 1, -Math.PI / 2, Math.PI * 1.6, 3.2, pack(c[0], c[1], c[2]), 0.32);
    }
  }
  if (!mjOn) {
    finish(blade.outline(sec.shown, tease), u);
    hurtPass(hk, hurtFlash);
  }
  feet = [hero.x, hero.y];
  {
    const [gx, gy] = HeroSecondary.world(hero, face, sk.grip);
    const [tx, ty] = HeroSecondary.world(hero, face, [sk.grip[0] + Math.cos(swordA) * RIG.blade, sk.grip[1] + Math.sin(swordA) * RIG.blade]);
    bladeAt.grip = toWorld(gx, -gy);
    bladeAt.tip = toWorld(tx, -ty);
    bladeAt.t = t;
  }
  // Hanged: he goes to silhouette as he is yanked away (only the eyes and the ripcord keep their colour); on the
  // respawn drop (Run's `frame.death`, phase 'respawn') he comes back out of it as the iris opens, and lands in a
  // burst of his blade's soul colour.
  if (death?.phase === 'respawn') {
    if (hero.grounded && !st.landed) {
      st.landed = true;
      const souls = blade.glow.length ? blade.glow : (['Blood'] as const);
      for (let j = 0; j < 6; j++) {
        const c = SOUL_RGB[souls[j % souls.length]];
        sec.burst(hero.x + (j - 2.5) * 0.12, -hero.y - 0.05, motion > 0 ? 3 : 1, -Math.PI / 2, Math.PI * 0.9, 3.4, pack(c[0], c[1], c[2]), 0.4);
      }
    }
  } else st.landed = false;
  if (!mjOn && (hanged > 0 || back > 0)) {
    const kk = Math.min(1, Math.max(hanged * 1.4, back)) * 0.88;
    for (let i = 0, n = BW * BH; i < n; i++) {
      const c = buf[i];
      if (!c || ids[i] === 4 || MAT.get(c) === 'eye') continue;
      buf[i] = pack(((c & 255) * (1 - kk) + 18 * kk) | 0, (((c >> 8) & 255) * (1 - kk) + 12 * kk) | 0, (((c >> 16) & 255) * (1 - kk) + 24 * kk) | 0);
    }
  }

  // ---- out to the stage at whole art pixels ----
  if (!mjOn) {
    const IW = img!.width;
    for (let y = 0; y < BH; y++) imgPx.set(buf.subarray(y * BW, y * BW + BW), y * IW);
    og!.putImageData(img!, 0, 0, 0, 0, BW, BH);
  }
  g.save();
  const m = g.getTransform();
  if (Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6) g.setTransform(m.a, 0, 0, m.d, Math.round(m.e), Math.round(m.f));
  if (face < 0) g.scale(-1, 1);
  // Spin turn: the body narrows edge-on about the hip (never thinner than 40 %, so it stays a silhouette); the
  // mirror for its back view is already in `face`.
  const tw = Math.abs(turnScale(sk.turn));
  if (tw < 0.999) {
    const hx = sk.hip[0] * u;
    g.translate(hx, 0);
    g.scale(tw, 1);
    g.translate(-hx, 0);
  }
  g.imageSmoothingEnabled = false;
  // Focus point for painters (the hood, between neck and crown). No backlight disc: the rim separates him.
  {
    const fu = mjOn ? u * MJ_SCALE : u;
    const cx = Math.round((sk.neck[0] * 0.7 + sk.hip[0] * 0.3) * fu),
      cy = Math.round((sk.neck[1] - 0.06) * fu);
    const tm = g.getTransform();
    heroFocus.x = tm.e + tm.a * cx;
    heroFocus.y = tm.f + tm.d * (cy - 0.12 * fu);
    heroFocus.r = 0.8 * fu;
  }
  if (mjOn) {
    blitMj(g);
    g.imageSmoothingEnabled = false;
  } else g.drawImage(out!, 0, 0, BW, BH, X0, Y0, BW, BH);
  Object.assign(last, { t, x: hero.x, y: hero.y, face, X0, Y0, mj: mjOn });
  if (!mjOn) probeHero(g, frame);
  // sparks (rig px; already mirrored by the transform)
  for (const s of sec.sparks) {
    const [lx, ly] = local(s.x, s.y);
    const c = s.c;
    const fade = s.life / s.max;
    g.fillStyle = `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
    const sz = fade > 0.6 ? 2 : 1;
    g.fillRect(Math.round(lx * u), Math.round(ly * u), sz, sz);
  }
  // sprite FX (world-anchored puffs, then the dash's speed lines trailing the hero)
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i];
    const age = sec.shown - p.at;
    if (age < -0.05 || age > p.life) {
      puffs.splice(i, 1);
      continue;
    }
    const [lx, ly] = local(p.x, p.y);
    const fade = age > p.life * 0.55 ? 1 - (age - p.life * 0.55) / (p.life * 0.45) : 1;
    drawFx(g, p.name, lx * u, ly * u, u, { scale: p.scale, angle: p.angle, pivot: p.pivot, alpha: fade });
  }
  if (hero.move === 'dash' && motion > 0) drawFx(g, 'speed', -0.12 * u, -0.45 * u, u, { scale: 0.75, pivot: 'r', alpha: 1 - hero.moveT * 0.6 });
  g.restore();
}

/** Readability probe for capture scripts (off unless `globalThis.__heroProbe` is set): the stage pixels the hero
 *  covered this frame, classed 1 hood, 2 ink outline, 3 body, 4 smear, plus the camera shake, so a script can measure
 *  the hood against the stage and the silhouette against its background in the screenshot. */
type HeroProbe = { t: number; shake: [number, number]; px: number[] };
function probeHero(g: G, frame: RunFrame) {
  const probe = (globalThis as { __heroProbe?: HeroProbe }).__heroProbe;
  if (!probe) return;
  const m = g.getTransform();
  probe.t = frame.t;
  probe.shake = [frame.camera.shakeX, frame.camera.shakeY];
  const px: number[] = [];
  for (let y = 0; y < BH; y++)
    for (let x = 0; x < BW; x++) {
      const i = y * BW + x;
      if (!buf[i]) continue;
      const k = ids[i] === HOOD_ID ? 1 : ids[i] === 255 ? 2 : ids[i] === SMEAR_ID ? 4 : 3;
      px.push(Math.floor(m.a * (X0 + x + 0.5) + m.c * (Y0 + y + 0.5) + m.e), Math.floor(m.b * (X0 + x + 0.5) + m.d * (Y0 + y + 0.5) + m.f), k);
    }
  probe.px = px;
}

/** Horizontal draw scale through a spin turn (signed: negative = mirrored back view), clamped to ±0.4. */
const turnScale = (turn: number) => (turn < 0 ? -1 : 1) * Math.max(0.4, Math.abs(turn));
/** Through a spin turn the buffer shows at x' = sgn·(hx + (x − hx)·a) in the front-facing frame (a = |scale|,
 *  sgn = −1 past edge-on: the mirror about the origin). Maps a front-frame column to its buffer column, or with
 *  `fwd` a buffer column to the front frame. */
function turnX(sk: { turn: number; hip: readonly number[] }, u: number, x: number, fwd = false): number {
  const sc = turnScale(sk.turn);
  const a = Math.abs(sc),
    sgn = Math.sign(sc),
    hx = sk.hip[0] * u;
  return fwd ? sgn * (hx + (x - hx) * a) : hx + (sgn * x - hx) / a;
}

/** Blit a sprite, dropping pixels below the floor line (a grounded blade never shows through the platform). */
function blitClipped(p: Placed, floor: number) {
  const { s } = p;
  const keep = Math.max(0, Math.min(s.h, floor - p.y));
  if (keep >= s.h) return blit(p);
  blit({ ...p, s: { ...s, h: keep } });
}

/** The red spine chain: alternating bright/dark links along the rope, an iron hook at the end. */
function chainPixels(local: (x: number, y: number) => [number, number], u: number) {
  const r = sec.chain;
  const red = pack(214, 38, 69),
    dark = pack(122, 20, 44),
    hi = pack(255, 120, 130),
    iron = pack(110, 100, 132);
  let k = 0;
  for (let i = 0; i < r.n - 1; i++) {
    const [ax, ay] = local(r.x[i], r.y[i]);
    const [bx, by] = local(r.x[i + 1], r.y[i + 1]);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * u));
    for (let j = 0; j < n; j++, k++) {
      const x = Math.round((ax + ((bx - ax) * j) / n) * u),
        y = Math.round((ay + ((by - ay) * j) / n) * u);
      const link = (k >> 1) % 2;
      plot(x, y, link ? red : dark, 4);
      if (link) plot(x, y - 1, hi, 4);
    }
  }
  const [ex, ey] = local(r.x[r.n - 1], r.y[r.n - 1]);
  const x = Math.round(ex * u),
    y = Math.round(ey * u);
  plot(x, y, iron, 4);
  plot(x + 1, y, iron, 4);
  plot(x, y + 1, iron, 4);
  plot(x - 1, y + 1, iron, 4);
}
