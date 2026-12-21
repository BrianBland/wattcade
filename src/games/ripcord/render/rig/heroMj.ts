// RIPCORD painted hero (owner: Blade). Astra's painted side-view parts
// (tools/ripcord-art/hero_mj.py → art/hero-mj.webp + hero-mj.json) posed from the game's own skeleton (heroPose.ts):
// the legs are the skeleton's legs, the body hangs from its hip at its lean, the arms solve from the painted shoulders
// to its hands, the cleaver sits at its grip, the coat follows the secondary sim's rope. Composited in full colour on
// an offscreen canvas at the screen's density (≤ 2× the fine layer), then a warm rim on the lit edge, the struck flash
// and the hanged silhouette, all as canvas compositing (no per-pixel JS). heroDraw.ts owns the rest (pose, impacts,
// sparks, puffs, the pixel FX layers).
import { RIG, ik, type Skeleton } from './heroPose';
import type { BladeAnim, Soul } from './heroBlade';
import { SOUL_RGB } from './heroBlade';
import mjUrl from './art/hero-mj.webp';
import { HERO_RIM } from '../run/tune';
import meta from './art/hero-mj.json';

type RGB = readonly [number, number, number];
type Pt = readonly [number, number];
type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The painted hero is drawn this much larger than the rig about his feet: Astra's figure is long-legged with a small
 *  head (0.95 u to the hood's peak where the rig's poses were drawn for ~1.13 u), and the brief's ~105
 *  CSS px read at 1/6 play height needs the bigger figure. */
export const MJ_SCALE = 1.22;

type PartMeta = { rect: number[]; pivot: number[]; z?: number; side?: string; axis?: number[]; eye?: number[]; kind?: string };
export type MjMeta = {
  master: number;
  lift: number;
  footH: number;
  height: number;
  joints: Record<'hipN' | 'hipF' | 'coat' | 'shoulderN' | 'shoulderF' | 'neck', number[]>;
  parts: Record<string, PartMeta>;
};
export const MJ = meta as unknown as MjMeta;

/** Bone lengths of the painted arms (pose.py: 99 and 110 cell px, the same units as the legs). */
const K_CELL = (RIG.thigh + RIG.shin) / 257;
const UPPER = 99 * K_CELL;
const FORE = 110 * K_CELL;
/** How far an arm may stretch past its painted reach to keep the fist on the grip. */
const ARM_STRETCH = 1.18;

/** The head's angle for a skeleton (rad, world): level with what's ahead, never further off the body than the collar
 *  can cover. `sway` is the secondary sim's lag. */
export function headAngle(sk: Pick<Skeleton, 'torsoRot' | 'headRot'>, sway: number): number {
  const lean = sk.torsoRot;
  return lean + clamp(sk.headRot - lean + sway - HEAD_LEVEL * lean, -HEAD_MAX, HEAD_MAX);
}
const HEAD_LEVEL = 0.6;
const HEAD_MAX = 0.55;

/** One posed draw: part `name` with its pivot at (x, y) in rig units (y down), rotated `rot`, scaled (sx, sy). */
export type Draw = { name: string; x: number; y: number; rot: number; sx: number; sy: number; z: number };
export type MjExtra = {
  /** Coat rope directions (local, rad) for the outer tail and the lining, and the sword angle drawn. */
  tail: number;
  lining: number;
  swordA: number;
  sword: string;
  /** The hood's lag (rad, the secondary sim's). */
  hood?: number;
  /** Smear part: drawn with the blade's transform, mirrored for a counter-clockwise swing; 0 = none. */
  smear: number;
  smearDir: number;
};
const has = (n: string) => n in MJ.parts;
const restOf = (n: string) => {
  const p = MJ.parts[n];
  if (!p) return 0;
  if (p.axis) return Math.atan2(p.axis[1], p.axis[0]);
  return 0;
};
/** The coat's painted direction (pivot to the middle of its hem), so the rope turns it from there. */
function coatRest(n: string) {
  const p = MJ.parts[n];
  if (!p) return Math.PI * 0.7;
  const [, , w, h] = p.rect;
  return Math.atan2(h * 0.62 - p.pivot[1], w * 0.3 - p.pivot[0]);
}
const TAIL_REST = coatRest('tail');
const LINING_REST = coatRest('lining');

/** A limb part stretched between two joints along its painted axis (pose.py `link`: x scale kept, y fitted). */
function link(name: string, a: Pt, b: Pt, z: number, out: Draw[]) {
  const p = MJ.parts[name];
  if (!p?.axis) return;
  const [ax, ay] = p.axis;
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) * MJ.master;
  const sy = Math.sqrt(Math.max(0, len * len - ax * ax)) / ay;
  out.push({ name, x: a[0], y: a[1], rot: Math.atan2(dy, dx) - Math.atan2(ay * sy, ax), sx: 1, sy, z });
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rot = (p: readonly number[], a: number): [number, number] => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];

/**
 * The painted hero's draws for a skeleton (pure; rig units, feet at the origin, y down, facing +x), sorted back to
 * front. The body is raised by the painted boot's extra height (`lift`) so planted soles stand on the floor; the blade
 * stays at the skeleton's grip (the smear, reach and impacts are sized for it).
 */
export function mjPose(sk: Skeleton, ex: MjExtra): Draw[] {
  const L = MJ.lift;
  const out: Draw[] = [];
  const up = (p: Pt): [number, number] => [p[0], p[1] - L];
  const body = up(sk.hip);
  const lean = sk.torsoRot;
  const J = (k: keyof MjMeta['joints']): [number, number] => {
    const r = rot(MJ.joints[k], lean);
    return [body[0] + r[0], body[1] + r[1]];
  };
  // Legs: the skeleton's own chain (same bone lengths), raised by the lift.
  for (const [side, z0, hip, knee, ankle] of [
    ['far', 1, sk.hipF, sk.kneeF, sk.ankleF],
    ['near', 11, sk.hipN, sk.kneeN, sk.ankleN],
  ] as const) {
    const h = up(hip),
      k = up(knee),
      a = up(ankle);
    link(`${side}_thigh`, h, k, z0, out);
    link(`${side}_shin`, k, a, z0 + 1, out);
    // The boot lies flat on the floor; lifted, it follows the shin (toes trail down behind, flex up in front).
    const shinA = Math.atan2(a[1] - k[1], a[0] - k[0]);
    const air = clamp((-ankle[1] - RIG.sole) / 0.07, 0, 1);
    const footRot = clamp((shinA - Math.PI / 2) * 0.85, -0.55, 1.15) * air;
    out.push({ name: `${side}_foot`, x: a[0], y: a[1], rot: footRot, sx: 1, sy: 1, z: z0 + 2 });
  }
  out.push({ name: 'body', x: body[0], y: body[1], rot: lean, sx: 1, sy: 1, z: 30 });
  // Hood and skull: hung from the neck behind the collar. He keeps his eyes on what's ahead: the head gives back most of
  // the body's lean, and takes the pose's own nod.
  const neck = J('neck');
  out.push({ name: 'hood', x: neck[0], y: neck[1], rot: headAngle(sk, ex.hood ?? 0), sx: 1, sy: 1, z: 29 });
  // Coat: the outer tail and the crimson lining hang from the waist and turn with the rope (clamped to what the
  // painting can take before its waist tears from the belt).
  const coat = J('coat');
  if (has('lining')) out.push({ name: 'lining', x: coat[0], y: coat[1], rot: clamp(ex.lining - LINING_REST, -0.55, 0.9) + lean * 0.4, sx: 1, sy: 1, z: 0 });
  if (has('tail')) out.push({ name: 'tail', x: coat[0], y: coat[1], rot: clamp(ex.tail - TAIL_REST, -0.55, 0.9) + lean * 0.4, sx: 1, sy: 1, z: 31 });
  // Arms: Astra's far arm holds the weapon (its shoulder is the forward one): it reaches the skeleton's grip; the near
  // arm (drawn over the body) reaches the skeleton's other hand (the pommel when two-handed, else its free swing).
  const arm = (side: 'near' | 'far', sh: Pt, hand: Pt, z: number) => {
    const d = Math.hypot(hand[0] - sh[0], hand[1] - sh[1]);
    const s = clamp(d / ((UPPER + FORE) * 0.985), 1, ARM_STRETCH);
    const [ex2, ey2, hx, hy] = ik(sh[0], sh[1], hand[0], hand[1], UPPER * s, FORE * s, -1);
    link(`${side}_upper`, sh, [ex2, ey2], z, out);
    link(`${side}_fore`, [ex2, ey2], [hx, hy], z + 1, out);
  };
  arm('far', J('shoulderF'), sk.grip, 24);
  arm('near', J('shoulderN'), sk.handF, 34);
  const sw = has(ex.sword) ? ex.sword : 'sword';
  out.push({ name: sw, x: sk.grip[0], y: sk.grip[1], rot: ex.swordA, sx: 1, sy: 1, z: 23 });
  if (ex.smear > 0 && has('smear')) out.push({ name: 'smear', x: sk.grip[0], y: sk.grip[1], rot: ex.swordA, sx: 1, sy: ex.smearDir < 0 ? -1 : 1, z: 22 });
  return out.sort((a, b) => a.z - b.z);
}

/** Rig-unit bounds of a set of draws (each part's rect corners through its transform). */
export function drawBounds(ds: readonly Draw[]): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const d of ds) {
    const p = MJ.parts[d.name];
    if (!p) continue;
    const [, , w, h] = p.rect;
    const k = 1 / MJ.master;
    const c = Math.cos(d.rot),
      s = Math.sin(d.rot);
    for (const [u, v] of [
      [-p.pivot[0], -p.pivot[1]],
      [w - p.pivot[0], -p.pivot[1]],
      [-p.pivot[0], h - p.pivot[1]],
      [w - p.pivot[0], h - p.pivot[1]],
    ]) {
      const lx = u * d.sx * k,
        ly = v * d.sy * k;
      const x = d.x + lx * c - ly * s,
        y = d.y + lx * s + ly * c;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}

// ---------------------------------------------------------------- canvas side
let img: HTMLImageElement | null = null;
let loading: Promise<void> | null = null;
export const mjAtlas = {
  get ready() {
    return !!img;
  },
  load(): Promise<void> {
    if (loading) return loading;
    loading = new Promise<void>((ok) => {
      if (typeof Image === 'undefined') return ok();
      const im = new Image();
      im.onload = () => {
        img = im;
        ok();
      };
      im.onerror = () => ok();
      im.src = mjUrl;
    });
    return loading;
  },
};

function canvas(w: number, h: number): Canvas {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
}
type Surf = { c: Canvas; g: Ctx };
function surf(s: Surf | null, w: number, h: number): Surf {
  if (s && s.c.width >= w && s.c.height >= h) return s;
  const c = canvas(Math.max(w, s?.c.width ?? 0, 64), Math.max(h, s?.c.height ?? 0, 64));
  return { c, g: c.getContext('2d') as Ctx };
}
/** The hero (H), a scratch mask (M) and a second scratch for the erosion (E). Grow-only. */
let H: Surf | null = null;
let M: Surf | null = null;
let E: Surf | null = null;
/** His body alone (no blade, smear or FX), box-sized: the mask the rim and hurt edge are cut from. */
let B: Surf | null = null;

/** Soul-tinted glow masks, per (blade, colours): a multiply of the white mask, its alpha restored. */
const tinted = new Map<string, Canvas>();
function tintedGlow(name: string, cols: readonly RGB[]): Canvas | null {
  const p = MJ.parts[name + 'Glow'];
  if (!p || !img) return null;
  const key = `${name}|${cols.map((c) => c.join(',')).join('|')}`;
  let c = tinted.get(key);
  if (c) return c;
  const [x, y, w, h] = p.rect;
  c = canvas(w, h);
  const g = c.getContext('2d') as Ctx;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  g.globalCompositeOperation = 'multiply';
  if (cols.length > 1) {
    // a compound alternates its parents' colours by segment along the blade (from the grip)
    const gr = g.createLinearGradient(p.pivot[0], 0, w, 0);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const css = `rgb(${cols[i % cols.length].join(',')})`;
      gr.addColorStop(i / n, css);
      gr.addColorStop(Math.min(1, (i + 1) / n - 1e-3), css);
    }
    g.fillStyle = gr;
  } else g.fillStyle = `rgb(${cols[0].join(',')})`;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  if (tinted.size > 24) tinted.delete(tinted.keys().next().value!);
  tinted.set(key, c);
  return c;
}

/** The slash trail in the lead soul's colour (a compound runs from one parent's to the other's), or pale steel. */
const STEEL_TRAIL: RGB = [226, 222, 214];
function tintedSmear(cols: readonly RGB[]): Canvas | null {
  const p = MJ.parts.smear;
  if (!p || !img) return null;
  const list = cols.length ? cols : [STEEL_TRAIL];
  const key = 'smear|' + list.map((c) => c.join(',')).join('|');
  let c = tinted.get(key);
  if (c) return c;
  const [x, y, w, h] = p.rect;
  c = canvas(w, h);
  const g = c.getContext('2d') as Ctx;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  g.globalCompositeOperation = 'multiply';
  const gr = g.createRadialGradient(p.pivot[0], p.pivot[1], h * 0.3, p.pivot[0], p.pivot[1], h);
  // the hot outer edge stays near white, the body takes the soul (a compound: its second parent on the inside)
  const a = list[0],
    b = list[list.length - 1];
  const hot = a.map((v) => Math.round(v + (255 - v) * 0.75));
  gr.addColorStop(0, `rgb(${b.join(',')})`);
  gr.addColorStop(0.55, `rgb(${b.join(',')})`);
  gr.addColorStop(0.72, `rgb(${a.join(',')})`);
  gr.addColorStop(0.95, `rgb(${a.join(',')})`);
  gr.addColorStop(0.975, `rgb(${hot.join(',')})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  if (tinted.size > 24) tinted.delete(tinted.keys().next().value!);
  tinted.set(key, c);
  return c;
}

/** His eye's light: a small crimson bloom over the socket, painted once. */
let eyeC: Canvas | null = null;
function eyeGlow(): Canvas {
  if (eyeC) return eyeC;
  const n = 64;
  eyeC = canvas(n, n);
  const g = eyeC.getContext('2d') as Ctx;
  const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  gr.addColorStop(0, 'rgba(255,120,90,1)');
  gr.addColorStop(0.2, 'rgba(255,40,32,0.75)');
  gr.addColorStop(0.5, 'rgba(255,16,24,0.16)');
  gr.addColorStop(1, 'rgba(255,0,20,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, n, n);
  return eyeC;
}
/** The eye in H device px for a skeleton. */
function eyeAt(sk: Skeleton, sway: number, R: number, X0: number, Y0: number): [number, number] | null {
  const eye = MJ.parts.hood?.eye;
  if (!eye) return null;
  const n = rot(MJ.joints.neck, sk.torsoRot),
    e = rot(eye, headAngle(sk, sway));
  return [(sk.hip[0] + n[0] + e[0]) * R - X0, (sk.hip[1] - MJ.lift + n[1] + e[1]) * R - Y0];
}

export type MjDraw = {
  sk: Skeleton;
  extra: MjExtra;
  /** On the ground: the smear is cut at the floor line. */
  grounded: boolean;
  /** Fine px per rig unit (heroU of the layer's u). */
  u: number;
  /** Rig-unit box that must also fit (chain, pixel smear) beyond the parts. */
  also: [number, number, number, number] | null;
  blade: BladeAnim;
  now: number;
  tease: { c: RGB; k: number } | null;
  rim: RGB;
  light: [number, number];
  /** 1 → 0 through a landed blow's stagger, and the first frames' flash 0..1. */
  hurt: number;
  flash: number;
  /** Hanged/respawn silhouette 0..1. */
  dark: number;
  /** Extra layers in the hero's z order, drawn with `toDev` (rig units → H device px). `under` sits behind the body
   *  (the ripcord chain), `smear` just under the blade, `over` on top (the form's arcs and rings). */
  layers: { under?: (g: Ctx, R: number, X0: number, Y0: number) => void; smear?: (g: Ctx, R: number, X0: number, Y0: number) => void; over?: (g: Ctx, R: number, X0: number, Y0: number) => void };
};

/** What the last frame left in H (for the Afterimage stamp and the blit). */
export const mjLast = { w: 0, h: 0, X0: 0, Y0: 0, S: 2, ok: false };

/** Radius of the eye's bloom (rig units). */
const EYE_R = 0.05;
const HURT_RED = 'rgb(255,46,58)';
const HURT_EDGE = 'rgb(178,14,38)';

/** Device px per fine px the hero is composited at: the screen's (dpr × zoom) in half steps, at most the atlas's 2×. */
export function mjDensity(ga: number): number {
  return clamp(Math.round(Math.abs(ga) * 2) / 2, 1, 2);
}

/** Composite the painted hero into H at `S` device px per fine px. Returns false before the atlas loads. */
export function composeMj(d: MjDraw, S: number): boolean {
  if (!img) {
    void mjAtlas.load();
    return false;
  }
  const ds = mjPose(d.sk, d.extra);
  let [x0, y0, x1, y1] = drawBounds(ds);
  if (d.also) {
    x0 = Math.min(x0, d.also[0]);
    y0 = Math.min(y0, d.also[1]);
    x1 = Math.max(x1, d.also[2]);
    y1 = Math.max(y1, d.also[3]);
  }
  const R = d.u * S;
  const pad = Math.ceil(4 * S);
  const X0 = Math.floor(x0 * R) - pad,
    Y0 = Math.floor(y0 * R) - pad;
  const w = Math.min(2048, Math.ceil(x1 * R) + pad - X0),
    h = Math.min(2048, Math.ceil(y1 * R) + pad - Y0);
  H = surf(H, w, h);
  const g = H.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, w, h);
  g.imageSmoothingEnabled = true;
  // (bilinear: the atlas is drawn near 1:1, and 'high' is a costly filter on a CPU-backed canvas)
  (g as CanvasRenderingContext2D).imageSmoothingQuality = 'low';
  const k = R / MJ.master;
  const put = (dr: Draw, name = dr.name, alpha = 1, to: Ctx = g, ox = X0, oy = Y0) => {
    const p = MJ.parts[name];
    if (!p) return;
    const c = Math.cos(dr.rot),
      s = Math.sin(dr.rot);
    to.setTransform(c * dr.sx * k, s * dr.sx * k, -s * dr.sy * k, c * dr.sy * k, dr.x * R - ox, dr.y * R - oy);
    to.globalAlpha = alpha;
    const [x, y, pw, ph] = p.rect;
    to.drawImage(img!, x, y, pw, ph, -p.pivot[0], -p.pivot[1], pw, ph);
  };
  let under = false;
  for (const dr of ds) {
    if (!under && dr.z >= 29 && d.layers.under) {
      under = true;
      g.setTransform(1, 0, 0, 1, 0, 0);
      d.layers.under(g, R, X0, Y0);
    }
    if (dr.name === 'smear') {
      // (a grounded swing's smear stops at the floor, like the blade)
      g.save();
      if (d.grounded) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.beginPath();
        g.rect(0, 0, w, Math.max(0, -Y0));
        g.clip();
      }
      const lit = tintedSmear(d.blade.k > 0.3 ? (d.blade.glow as readonly Soul[]).map((q) => SOUL_RGB[q]) : []);
      const sp = MJ.parts.smear;
      if (lit) {
        const c = Math.cos(dr.rot),
          s = Math.sin(dr.rot);
        g.setTransform(c * k, s * k, -s * dr.sy * k, c * dr.sy * k, dr.x * R - X0, dr.y * R - Y0);
        g.globalAlpha = d.extra.smear;
        g.drawImage(lit, -sp.pivot[0], -sp.pivot[1]);
      }
      g.restore();
      continue;
    }
    if (dr.z === 23) {
      if (d.layers.smear) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        d.layers.smear(g, R, X0, Y0);
      }
      // (a grounded blade never shows through the platform: cut a fine px below the floor)
      g.save();
      if (d.grounded) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.beginPath();
        g.rect(0, 0, w, Math.max(0, S - Y0));
        g.clip();
      }
      put(dr);
      bladeGlow(g, dr, d, k, R, X0, Y0);
      g.restore();
      continue;
    }
    put(dr);
  }
  g.globalAlpha = 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (d.layers.over) d.layers.over(g, R, X0, Y0);
  // his body's box (every part but the blade and its smear), padded for the outer line
  const body = ds.filter((dr) => dr.z !== 23 && dr.z !== 22);
  const [bx0, by0, bx1, by1] = drawBounds(body);
  const bp = Math.ceil(3 * S);
  const box: Box = { x: Math.max(0, Math.floor(bx0 * R) - X0 - bp), y: Math.max(0, Math.floor(by0 * R) - Y0 - bp), w: 0, h: 0 };
  box.w = Math.min(w, Math.ceil(bx1 * R) - X0 + bp) - box.x;
  box.h = Math.min(h, Math.ceil(by1 * R) - Y0 + bp) - box.y;
  mjLast.w = w;
  mjLast.h = h;
  if (box.w > 0 && box.h > 0) {
    // (the mask is his body only: a translucent smear or FX in H would leak the rim across their whole box)
    B = surf(B, box.w, box.h);
    const bg = B.g;
    bg.setTransform(1, 0, 0, 1, 0, 0);
    bg.globalCompositeOperation = 'source-over';
    bg.globalAlpha = 1;
    bg.clearRect(0, 0, box.w, box.h);
    bg.imageSmoothingEnabled = true;
    (bg as CanvasRenderingContext2D).imageSmoothingQuality = 'low';
    for (const dr of body) put(dr, dr.name, 1, bg, X0 + box.x, Y0 + box.y);
    bg.globalAlpha = 1;
    rimPass(box, d.rim, d.light, S);
    if (d.hurt > 0) hurtPass(box, d.hurt, d.flash, S);
  }
  const ey = eyeAt(d.sk, d.extra.hood ?? 0, R, X0, Y0);
  if (ey) {
    const r = EYE_R * R;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 1;
    g.drawImage(eyeGlow(), ey[0] - r, ey[1] - r, 2 * r, 2 * r);
    g.globalCompositeOperation = 'source-over';
  }
  if (d.dark > 0) darkPass(w, h, d.dark, d.sk, R, X0, Y0);
  Object.assign(mjLast, { w, h, X0, Y0, S, ok: true });
  return true;
}

/** The blade's soul glow over its steel base: the tinted mask at the glow's ease, a shimmer running to the tip, the
 *  deck's tease, the transform beat's white burn from the hilt and a deck tick's lit segment. */
function bladeGlow(g: Ctx, dr: Draw, d: MjDraw, k: number, R: number, X0: number, Y0: number) {
  const name = dr.name;
  const p = MJ.parts[name + 'Glow'];
  if (!p || !img) return;
  const b = d.blade;
  const now = d.now;
  const souls = b.glow as readonly Soul[];
  const dim = 1 - 0.5 * d.hurt;
  const burn = b.burn(now);
  const tk = d.tease ? clamp(d.tease.k, 0, 1) : 0;
  const tick = b.tickSeg(now);
  if (b.k < 0.02 && burn <= 0 && tk <= 0 && tick < 0) return;
  const c = Math.cos(dr.rot),
    s = Math.sin(dr.rot);
  g.setTransform(c * k, s * k, -s * k, c * k, dr.x * R - X0, dr.y * R - Y0);
  const [x, y, w, h] = p.rect;
  const ox = -p.pivot[0],
    oy = -p.pivot[1];
  const Lpx = RIG.blade * MJ.master;
  const blit = (src: Canvas | HTMLImageElement, sx: number, sy: number, a: number, op: GlobalCompositeOperation = 'source-over') => {
    if (a <= 0.01) return;
    g.globalAlpha = a;
    g.globalCompositeOperation = op;
    g.drawImage(src, sx, sy, w, h, ox, oy, w, h);
  };
  const band = (from: number, to: number, f: () => void) => {
    g.save();
    g.beginPath();
    g.rect(from * Lpx, oy, (to - from) * Lpx, h);
    g.clip();
    f();
    g.restore();
  };
  if (souls.length && b.k > 0.02) {
    const t = tintedGlow(name, souls.map((q) => SOUL_RGB[q]));
    if (t) {
      blit(t, 0, 0, b.k * dim);
      // shimmer bands every 0.2 of the blade, moving to the tip
      if (b.k > 0.5)
        for (let n = -1; n < 6; n++) {
          const a = (n + ((now * 4.5) % 1)) / 5;
          if (a > 1 || a + 0.032 < 0) continue;
          band(a, a + 0.032, () => blit(t, 0, 0, 0.55 * b.k * dim, 'lighter'));
        }
    }
  }
  if (tk > 0) {
    const t = tintedGlow(name, [d.tease!.c]);
    if (t) blit(t, 0, 0, tk * 0.8);
  }
  if (burn > 0) band(0, Math.min(1.05, burn * 1.6), () => blit(img!, x, y, burn));
  if (tick >= 0) band(tick / 6, (tick + 1) / 6, () => blit(img!, x, y, 0.75));
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** A sub-rectangle of H in device px (the rim and the hurt edge run only over his body, never the whole blade box:
 *  canvas compositing is fill-rate bound). */
type Box = { x: number; y: number; w: number; h: number };

/** M (box-sized) = the pixels of H's box where H shifted by (dx, dy) is empty: an edge band opposite the shift. */
function edgeBand(b: Box, dx: number, dy: number) {
  M = surf(M, b.w, b.h);
  const m = M.g;
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.globalAlpha = 1;
  m.globalCompositeOperation = 'copy';
  m.drawImage(B!.c, 0, 0, b.w, b.h, 0, 0, b.w, b.h);
  m.globalCompositeOperation = 'destination-out';
  m.drawImage(B!.c, 0, 0, b.w, b.h, dx, dy, b.w, b.h);
  return m;
}

/** The rim (HERO_RIM): the district colour on his lit edge (`band` wide) with a white-hot core (`core` wide), a light
 *  line just outside the lit silhouette and an ink line outside the shadow side. */
function rimPass(b: Box, rim: RGB, light: [number, number], S: number) {
  const n = Math.hypot(light[0], light[1]) || 1;
  const lx = light[0] / n,
    ly = light[1] / n;
  const R = HERO_RIM;
  const css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;
  const hot = rim.map((v) => v + (255 - v) * R.hot);
  const g = H!.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const inner = (width: number, colour: string, alpha: number) => {
    if (width <= 0 || alpha <= 0) return;
    const m = edgeBand(b, -lx * width * S, -ly * width * S);
    m.globalCompositeOperation = 'source-in';
    m.fillStyle = colour;
    m.fillRect(0, 0, b.w, b.h);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = alpha;
    g.drawImage(M!.c, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h);
  };
  inner(R.band, css(rim), R.strength * R.tint);
  inner(R.core, css(hot), R.strength);
  // outside lines: H moved by (dx, dy), minus H itself, drawn behind him
  const outer = (dx: number, dy: number, colour: string, alpha: number) => {
    if (alpha <= 0) return;
    M = surf(M, b.w, b.h);
    const m = M.g;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalAlpha = 1;
    m.globalCompositeOperation = 'copy';
    m.drawImage(B!.c, 0, 0, b.w, b.h, dx, dy, b.w, b.h);
    m.globalCompositeOperation = 'destination-out';
    m.drawImage(B!.c, 0, 0, b.w, b.h, 0, 0, b.w, b.h);
    m.globalCompositeOperation = 'source-in';
    m.fillStyle = colour;
    m.fillRect(0, 0, b.w, b.h);
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = alpha;
    g.drawImage(M!.c, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h);
  };
  outer(lx * S, ly * S, css(hot), R.glow);
  outer(-lx * S, -ly * S, 'rgb(10,6,14)', R.ink);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** A landed blow: a red flash over him for the first frames, then a red edge all round through the stagger. */
function hurtPass(b: Box, k: number, flash: number, S: number) {
  const g = H!.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (flash > 0) {
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.72 * flash;
    g.fillStyle = HURT_RED;
    g.fillRect(0, 0, mjLast.w, mjLast.h);
  }
  // edge = H minus H eroded by ~1.5 fine px (the erosion: H kept only where all four shifted copies cover it)
  E = surf(E, b.w, b.h);
  const e = E.g;
  const r = Math.max(1, Math.round(1.5 * S));
  e.setTransform(1, 0, 0, 1, 0, 0);
  e.globalAlpha = 1;
  e.globalCompositeOperation = 'copy';
  e.drawImage(B!.c, 0, 0, b.w, b.h, 0, 0, b.w, b.h);
  e.globalCompositeOperation = 'destination-in';
  for (const [dx, dy] of [
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ])
    e.drawImage(B!.c, 0, 0, b.w, b.h, dx, dy, b.w, b.h);
  M = surf(M, b.w, b.h);
  const m = M.g;
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.globalAlpha = 1;
  m.globalCompositeOperation = 'copy';
  m.drawImage(B!.c, 0, 0, b.w, b.h, 0, 0, b.w, b.h);
  m.globalCompositeOperation = 'destination-out';
  m.drawImage(E.c, 0, 0, b.w, b.h, 0, 0, b.w, b.h);
  m.globalCompositeOperation = 'source-in';
  m.fillStyle = flash > 0 ? 'rgb(96,0,16)' : HURT_EDGE;
  m.fillRect(0, 0, b.w, b.h);
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = flash > 0 ? 0.9 : 0.85 * Math.min(1, k * 1.6);
  g.drawImage(M.c, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** Hanged/respawn: he goes to silhouette; only the eye keeps its red. */
function darkPass(w: number, h: number, kk: number, sk: Skeleton, R: number, X0: number, Y0: number) {
  const g = H!.g;
  const a = Math.min(1, kk) * 0.88;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = a;
  g.fillStyle = 'rgb(18,12,24)';
  g.fillRect(0, 0, w, h);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  const ey = eyeAt(sk, 0, R, X0, Y0);
  if (ey) {
    g.fillStyle = `rgba(255,58,36,${0.6 + 0.4 * a})`;
    g.beginPath();
    g.arc(ey[0], ey[1], Math.max(1.5, 0.011 * R), 0, Math.PI * 2);
    g.fill();
  }
}

/** Blit H to `g` (whose transform maps fine px; already mirrored/narrowed by the caller) with the rig origin at 0. */
export function blitMj(g: CanvasRenderingContext2D) {
  if (!H || !mjLast.ok) return;
  const { w, h, X0, Y0, S } = mjLast;
  g.imageSmoothingEnabled = true;
  g.drawImage(H.c, 0, 0, w, h, X0 / S, Y0 / S, w / S, h / S);
}

/** The last frame as one flat `fill` colour with an `edge` rim, at H's density (`scale` px per fine px), for the
 *  Afterimage; null before a frame. */
export function stampMj(fill: RGB, edge: RGB): { c: Canvas; X0: number; Y0: number; scale: number } | null {
  if (!H || !mjLast.ok) return null;
  const { w, h, X0, Y0, S } = mjLast;
  const c = canvas(w, h);
  const g = c.getContext('2d') as Ctx;
  g.drawImage(H.c, 0, 0, w, h, 0, 0, w, h);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = `rgb(${fill.join(',')})`;
  g.fillRect(0, 0, w, h);
  // edge: the stamp minus itself shifted each way
  const m = canvas(w, h);
  const mg = m.getContext('2d') as Ctx;
  mg.drawImage(c, 0, 0);
  mg.globalCompositeOperation = 'destination-in';
  const r = Math.max(1, Math.round(S));
  for (const [dx, dy] of [
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ])
    mg.drawImage(c, dx, dy);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgb(${edge.join(',')})`;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = `rgb(${fill.join(',')})`;
  g.drawImage(m, 0, 0);
  // (the inner part re-filled flat: the eroded copy is already the fill colour)
  return { c, X0: X0 / S, Y0: Y0 / S, scale: S };
}
