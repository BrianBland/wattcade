// RIPCORD v3 Bestiary: bosses in the pixel stage. The Archbishop is the gold cathedral on insect legs (cutout from
// the Grok sheet): it scuttles on a tripod gait from its world motion, rears back as its bell swings wide and slams
// down with a clang, slumps onto cracked knees, its heart swells as the
// armor falls, burst pipes vent steam, the tiny furious priest rides the porch, hits flash its outline, shake it and
// knock gold plates off, and it dies split in two with legs and pipes flying. Elites (concept 19 cutouts) breathe,
// crack, buckle and recoil, and are cleaved like the commons. Drawn at the origin (feet), `u` art px per unit.
import type { BossView } from '../../sim/boss';
import { hasArt, type ArtMode } from './foeArt';
import { drawFx } from './fxAtlas';
import { artBit, artHalf, artSprite, type Sprite } from './foeSprites';
import { BELL_PIVOT, bellAngle, BossGait, inBell, legWarp, type LegPose } from './foeBossWarp';

type G = CanvasRenderingContext2D;
export type BossLook = 'archbishop' | 'kennelmaster' | 'ossuary-queen' | 'foundry-abbot' | 'market-saint';
export type BossPose = {
  t: number;
  /** 0..1 armor left. */
  armor: number;
  /** 0..1 slump onto the knees (Archbishop). */
  slump: number;
  /** Seconds since the last hit landed on the show clock (-1 none recent): the stagger holds through a hitstop. */
  hitS: number;
  /** Real seconds since the first frame that drew the hit (the one lighter frame is that frame alone; a hitstop never
   *  stretches it). */
  flashS?: number;
  phase: 'first' | 'second';
  /** Seconds since death (-1 alive). */
  dying: number;
  facing: 1 | -1;
  knees?: number;
  kneesMax?: number;
  pipes?: number;
  pipesMax?: number;
  /** 0..1 heart exposure. */
  heart?: number;
  /** Seconds since it fled (-1 not fleeing): the limp. */
  fled?: number;
  /** Leg phase in cycles from its world motion (`bossGait`); without it the legs shuffle in place. */
  gait?: number;
};

let motion = 1;
export const setBossMotion = (m: number) => void (motion = m);

/** The leg clock the renderer feeds with the boss's world x each frame (reset it when no boss is on stage). */
export const bossGait = new BossGait();

/** Map the sim's view to a pose. `hitAt` = sim time of the latest blow on the boss (an fx), else -1. `clock` drives
 *  the idle, telegraph and toll loop: pass the show clock (it stops in hitstop, so a freeze holds the boss too). */
export function bossPoseOf(v: BossView, t: number, hitAt = -1, facing: 1 | -1 = -1, clock = t): BossPose {
  // the blow's reaction runs on the show clock from the moment it landed, so the stagger, shake and chips hold in the
  // hitstop with everything else (review iter 3, #10)
  if (hitAt !== hitMemo.at) hitMemo = { at: hitAt, clock: clock - Math.max(0, t - hitAt), t0: t };
  const hs = clock - hitMemo.clock;
  const live = hitAt >= 0 && t - hitAt < 1.2 && hs < 0.8;
  return {
    t: clock,
    armor: v.armor,
    slump: v.slump,
    hitS: live ? Math.max(0, hs) : -1,
    flashS: live ? t - hitMemo.t0 : -1,
    phase: v.phase === 'second' ? 'second' : 'first',
    dying: v.slainAt >= 0 ? t - v.slainAt : -1,
    facing,
    knees: v.knees,
    kneesMax: v.kneesMax,
    pipes: v.pipes,
    pipesMax: v.pipesMax,
    heart: v.heart,
    fled: v.fledAt >= 0 ? t - v.fledAt : -1,
  };
}

let hitMemo = { at: -1, clock: 0, t0: 0 };
/** The hit frame and hold modes: one lighter frame inside a white outline, then a pale outline through the hold. */
function hitMode(p: BossPose): ArtMode {
  if (motion <= 0 || p.hitS < 0) return 'plain';
  return (p.flashS ?? p.hitS) < 0.03 ? 'tint' : p.hitS < 0.2 ? 'edge' : 'plain';
}

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Pixel spark star. */
function star(g: G, x: number, y: number, L: number, c = '#ffffff') {
  x = Math.round(x);
  y = Math.round(y);
  g.fillStyle = c;
  g.fillRect(x - L, y, L * 2 + 1, 1);
  g.fillRect(x, y - L, 1, L * 2 + 1);
}
/** Jagged ink crack through a sprite (deterministic by seed). */
function crack(g: G, x: number, y: number, len: number, seed: number) {
  g.fillStyle = '#14081a';
  let cx = Math.round(x),
    cy = Math.round(y);
  for (let i = 0; i < len; i++) {
    g.fillRect(cx, cy, 1, 1);
    cy += 1;
    cx += hash(seed + i) < 0.33 ? -1 : hash(seed + i) > 0.66 ? 1 : 0;
    if (i % 4 === 3) g.fillRect(cx + (hash(seed * 3 + i) < 0.5 ? -1 : 1), cy, 1, 1);
  }
}
/** Gold chips knocked off by a hit (analytic ballistic in sprite px). */
function chips(g: G, u: number, ox: number, oy: number, s: number, seed: number, names: string[], n: number) {
  if (s < 0 || s > 0.9) return;
  for (let i = 0; i < n; i++) {
    const vx = (hash(seed + i) * 2 - 0.3) * 2.6 * u,
      vy = -(1.5 + hash(seed + i * 7) * 2.5) * u,
      gr = 14 * u;
    const x = ox + vx * s,
      y = Math.min(-2, oy + vy * s + 0.5 * gr * s * s);
    const sp = artBit(names[i % names.length], u, s * (8 + i * 3));
    if (sp) g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
}

/** Draw a boss at the origin (its feet), facing `pose.facing`. */
export function drawBossRig(g: G, look: BossLook, pose: BossPose, u: number): void {
  if (!hasArt(look)) return fallback(g, look, pose, u);
  g.save();
  const m = g.getTransform();
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) g.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
  g.imageSmoothingEnabled = false;
  if (look === 'archbishop') archbishop(g, pose, u);
  else elite(g, look, pose, u);
  g.restore();
}

// ---------- the Archbishop ----------
/** Idle → telegraph → toll, on a loop (render-side; the sim gives the boss no attack clock). Seconds. */
export const ARCH_CYCLE = { idle: 3.1, rear: 0.85, toll: 0.55 } as const;
/** Where the Archbishop is in its loop at time `t`: `rear` 0..1 (rising, glowing: the telegraph) and seconds since
 *  the toll slammed down (-1 outside it). */
export function archCycle(t: number): { rear: number; toll: number } {
  const T = ARCH_CYCLE.idle + ARCH_CYCLE.rear + ARCH_CYCLE.toll;
  const c = ((t % T) + T) % T;
  if (c < ARCH_CYCLE.idle) return { rear: 0, toll: -1 };
  if (c < ARCH_CYCLE.idle + ARCH_CYCLE.rear) {
    const k = (c - ARCH_CYCLE.idle) / ARCH_CYCLE.rear;
    return { rear: k * k * (3 - 2 * k), toll: -1 };
  }
  const s = c - ARCH_CYCLE.idle - ARCH_CYCLE.rear;
  // the drop is two frames; the rest of the toll is the shudder and dust
  return { rear: Math.max(0, 1 - s / 0.07), toll: s };
}

/** Seconds since the telegraph began (-1 outside it). */
function rearS(t: number): number {
  const T = ARCH_CYCLE.idle + ARCH_CYCLE.rear + ARCH_CYCLE.toll;
  const c = (((t % T) + T) % T) - ARCH_CYCLE.idle;
  return c >= 0 && c < ARCH_CYCLE.rear ? c : -1;
}

/** Per sprite canvas: its pixels, the body with the bell cut out, the bell (with its own ink edge) and a scratch
 *  canvas for the warped legs. */
type ArchParts = {
  src: Uint8ClampedArray;
  body: HTMLCanvasElement;
  bell: HTMLCanvasElement;
  /** Bell canvas origin and its crown (pivot), sprite px. */
  bx: number;
  by: number;
  px: number;
  py: number;
  legs: HTMLCanvasElement;
  legImg: ImageData;
  pad: number;
};
const parts = new WeakMap<HTMLCanvasElement, ArchParts>();
const INK = [14, 8, 24];
function archParts(spr: Sprite, legH: number): ArchParts {
  const hit = parts.get(spr.c);
  if (hit) return hit;
  const W = spr.w,
    H = spr.h;
  const src = spr.c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const body = new Uint8ClampedArray(src);
  // the bell: every opaque pixel inside its polygon (sprite px → sheet fractions, past the 1-px outline pad)
  const fxOf = (x: number) => (x - 0.5) / (W - 2),
    fyOf = (y: number) => (y - 0.5) / (H - 2);
  let x0 = W,
    y0 = H,
    x1 = -1,
    y1 = -1;
  const isBell = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (src[i * 4 + 3] !== 255 || !inBell(fxOf(x), fyOf(y))) continue;
      isBell[i] = 1;
      body[i * 4 + 3] = 0;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  // the bell's old ink edge goes with it (else it hangs in the frame as a ghost line when the bell swings): ink
  // pixels touching the bell and no other body pixel
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (src[i * 4 + 3] !== 254) continue;
      let bell = false,
        other = false;
      for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) {
        if (isBell[j]) bell = true;
        else if (src[j * 4 + 3] === 255) other = true;
      }
      if (bell && !other) body[i * 4 + 3] = 0;
    }
  // the bell canvas: its pixels plus a fresh 1-px ink edge (it swings away from the frame it was drawn against)
  const bw = Math.max(1, x1 - x0 + 3),
    bh = Math.max(1, y1 - y0 + 3);
  const bd = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const sx = x0 - 1 + x,
        sy = y0 - 1 + y;
      const o = (y * bw + x) * 4;
      if (sx >= 0 && sy >= 0 && sx < W && sy < H && isBell[sy * W + sx]) {
        const i = (sy * W + sx) * 4;
        bd.set([src[i], src[i + 1], src[i + 2], 255], o);
        continue;
      }
      const near = (dx: number, dy: number) => {
        const X = sx + dx,
          Y = sy + dy;
        return X >= 0 && Y >= 0 && X < W && Y < H && isBell[Y * W + X] === 1;
      };
      if (near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1)) bd.set([INK[0], INK[1], INK[2], 255], o);
    }
  const cv = (d: Uint8ClampedArray, w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.putImageData(new ImageData(d as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    return c;
  };
  const pad = Math.ceil(legH * 0.35) + 2;
  const legs = document.createElement('canvas');
  legs.width = W + pad * 2;
  legs.height = legH + Math.ceil(H * 0.24) + 6;
  const legImg = new ImageData(legs.width, legs.height);
  const r: ArchParts = {
    src,
    body: cv(body, W, H),
    bell: cv(bd, bw, bh),
    bx: x0 - 1,
    by: y0 - 1,
    px: 1 + BELL_PIVOT[0] * (W - 2),
    py: 1 + BELL_PIVOT[1] * (H - 2),
    legs,
    legImg,
    pad,
  };
  parts.set(spr.c, r);
  return r;
}

const KNEES: ReadonlyArray<[number, number]> = [
  [0.12, 0.76],
  [0.27, 0.73],
  [0.4, 0.78],
  [0.62, 0.78],
  [0.76, 0.73],
  [0.9, 0.76],
];
const HEART: [number, number] = [0.565, 0.545];

function archbishop(g: G, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.6) return;
  const flash = hitMode(p);
  const spr = artSprite('archbishop', u, flash)!;
  const W = spr.w,
    H = spr.h;
  const ox = -spr.ax,
    oy = -spr.ay;
  g.scale(p.facing === 1 ? -1 : 1, 1); // the sheet faces left (bell trailing on the right)
  if (d >= 0) return archDeath(g, spr, p, u, d);
  const legH = Math.round(H * 0.34);
  const split = H - legH;
  const ap = archParts(spr, legH);
  // the loop (on the show clock: a hitstop holds it): idle, the telegraph (it rears back on its hind legs, the bell
  // swings wider and wider, the heart races), the toll (it slams down, the bell clangs)
  const cyc = p.slump > 0.6 ? { rear: 0, toll: -1 } : archCycle(p.t);
  const big = Math.max(0.35, motion);
  const tollShake = cyc.toll >= 0 && cyc.toll < 0.3 ? Math.round(Math.sin(cyc.toll * 70) * 3 * (1 - cyc.toll / 0.3)) : 0;
  const shake = motion ? (p.hitS >= 0 && p.hitS < 0.2 ? Math.round(Math.sin(p.hitS * 90) * 2 * (1 - p.hitS / 0.2)) : tollShake) : 0;
  const sl = p.slump;
  // legs: a tripod gait on its world motion (or a shuffle in place); slumped legs barely step
  const phase = p.gait ?? p.t * 0.9;
  const step = (1 - sl * 0.75) * (1 - cyc.rear * 0.4) * Math.max(0.5, motion);
  const lift = Math.round(cyc.rear * H * 0.12 * big);
  const tilt = Math.round(cyc.rear * H * 0.07 * big);
  const bob = Math.round(Math.abs(Math.sin(phase * Math.PI * 2)) * 2 * (1 - sl) * Math.max(0.5, motion));
  const kneel = p.hitS >= 0 && p.hitS < 0.4 ? (1 - p.hitS / 0.4) * 0.18 : 0; // a blow buckles the knees
  const tollSquash = cyc.toll >= 0 && cyc.toll < 0.22 ? 0.15 * (1 - cyc.toll / 0.22) * big : 0;
  const sink = Math.round((sl * 0.38 + kneel + tollSquash) * legH);
  g.translate(shake, 0);
  const lp: LegPose = {
    phase,
    amp: legH * 0.12 * step,
    lift: legH * 0.16 * step,
    sink,
    rise: bob + lift,
    tilt,
    tuck: legH * 0.22 * sl,
  };
  const L = ap.legs;
  legWarp(ap.src, W, split, legH, lp, ap.legImg.data, L.width, L.height, ap.pad);
  L.getContext('2d')!.putImageData(ap.legImg, 0, 0);
  g.drawImage(L, ox - ap.pad, -L.height);
  // the body (and everything on it) tips back with the rear: the front edge rises `tilt` px over the back
  const by = sink - bob - lift;
  g.save();
  const b = tilt / W;
  g.transform(1, b, 0, 1, 0, -tilt - b * ox);
  g.drawImage(ap.body, 0, 0, W, split, ox, oy + by, W, split);
  // the bell swings in its frame: a lazy sway, wider and wider through the telegraph, a clang on the toll
  const ang = Math.round((bellAngle(p.t, cyc.rear, cyc.toll) * Math.max(0.5, motion)) / 0.05) * 0.05;
  g.save();
  g.translate(Math.round(ox + ap.px), Math.round(oy + by + ap.py));
  g.rotate(ang);
  g.drawImage(ap.bell, Math.round(ap.bx - ap.px), Math.round(ap.by - ap.py));
  g.restore();
  // armor cracks spread over the facade as the plates go
  const nCr = Math.round((1 - p.armor) * 9);
  for (let i = 0; i < nCr; i++) crack(g, ox + W * (0.18 + hash(i * 3.1) * 0.64), oy + by + H * (0.2 + hash(i * 5.7) * 0.3), Math.round(H * 0.12), i * 11);
  // the heart: a lub-dub, faster as it is exposed and racing through the telegraph; each lub pops it and sends a
  // dotted ring of light out
  const heart = p.heart ?? 1 - p.armor;
  const hs = artSprite('archHeart', u, flash);
  if (hs) {
    const rs = rearS(p.t);
    const hz = rs >= 0 ? 3.2 : [1.1, 1.35, 1.7, 2.1][Math.min(3, Math.floor(heart * 4))];
    const bt = rs >= 0 ? rs * hz : p.t * hz;
    const bp = bt - Math.floor(bt); // 0 at the lub
    const env = (x: number) => (x >= 0 && x < 0.16 ? 1 - x / 0.16 : 0);
    const pop = Math.max(env(bp), 0.55 * env(bp - 0.24)) * (0.4 + 0.6 * motion);
    const sc = 0.7 + heart * 0.45 + pop * 0.24 + cyc.rear * 0.12;
    const hx = ox + W * HEART[0],
      hy = oy + by + H * HEART[1];
    // the standing ring: fewer dots when faint (no translucency); fat dots while it rears
    g.fillStyle = cyc.rear > 0.5 ? '#ffd0dc' : '#ff3054';
    const R = Math.round(hs.w * sc * (0.75 + cyc.rear * 0.9));
    const dots = Math.round(8 + (heart + cyc.rear) * 16);
    const dd = cyc.rear > 0.4 ? 2 : 1;
    for (let a = 0; a < dots; a++) {
      const th = (a / dots) * Math.PI * 2 + p.t * 0.6;
      g.fillRect(Math.round(hx + Math.cos(th) * R), Math.round(hy + Math.sin(th) * R), dd, dd);
    }
    // the pulse ring rides out on each lub and thins as it goes
    const age = bp / hz;
    if (motion && age < 0.3) {
      const k = age / 0.3;
      const Rp = Math.round(hs.w * sc * (0.7 + k * 1.3));
      const n = Math.round(22 * (1 - k)) + 6;
      g.fillStyle = k < 0.4 ? '#fff0f4' : '#ff6a8a';
      for (let a = 0; a < n; a++) {
        const th = (a / n) * Math.PI * 2;
        g.fillRect(Math.round(hx + Math.cos(th) * Rp), Math.round(hy + Math.sin(th) * Rp), 1, 1);
      }
    }
    const w = Math.round(hs.w * sc),
      h = Math.round(hs.h * sc);
    g.drawImage(hs.c, Math.round(hx - w / 2), Math.round(hy - h / 2), w, h);
  }
  // burst pipes vent steam from the organ
  const np = Math.round(((p.pipes ?? 0) / Math.max(1, p.pipesMax ?? 4)) * 5);
  for (let i = 0; i < np; i++) {
    const x = ox + W * (0.44 + i * 0.045),
      y = oy + by + H * 0.06;
    for (let s = 0; s < 4; s++) {
      const age = (p.t * 0.9 + s / 4 + i * 0.21) % 1;
      const r = 1 + Math.round(age * 3);
      g.fillStyle = age < 0.5 ? '#e6e2da' : '#9c968e';
      g.globalAlpha = 1 - age;
      g.fillRect(Math.round(x + Math.sin(age * 6 + i) * 2 - r), Math.round(y - age * H * 0.25 - r), r * 2, r * 2);
    }
    g.globalAlpha = 1;
  }
  // the tiny furious priest on the porch
  const pr = artSprite('archPriest', u, flash);
  if (pr) {
    const shakeFist = Math.floor(p.t * 6) % 2;
    g.drawImage(pr.c, Math.round(ox + W * 0.16 - pr.ax), Math.round(oy + by + H * 0.6 - pr.ay - shakeFist));
  }
  chips(g, u, ox + W * 0.5, oy + by + H * 0.45, p.hitS, 17, ['plateA', 'plateC', 'bit0', 'gear2'], 6);
  // a blow throws pixel impact sparks off the facade (never the white crosshair flare)
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', ox + W * 0.42, oy + by + H * 0.45, u, { scale: 0.55, angle: Math.PI + (p.t * 7) % 1, alpha: 1 - p.hitS / 0.14 });
  // the toll: the bell's sound rings out as stepped arcs either side of it (sound lines, never a ring round it)
  if (cyc.toll >= 0 && cyc.toll < 0.5) {
    const cx = ox + ap.px,
      cy = oy + by + ap.py + H * 0.12;
    for (let ring = 0; ring < 3; ring++) {
      const age = cyc.toll - ring * 0.08;
      if (age < 0 || age > 0.3) continue;
      const k = age / 0.3;
      const R = Math.round(H * (0.13 + k * 0.3));
      const n = Math.max(4, Math.round(R * 0.9));
      g.fillStyle = k < 0.4 ? '#f2e6c8' : '#bca878';
      const s2 = k < 0.45 ? 2 : 1;
      for (const side of [0, Math.PI])
        for (let a = 0; a < n; a++) {
          if (k > 0.6 && a % 2) continue; // the far arcs break up as they fade
          const th = side + (a / (n - 1) - 0.5) * 1.1;
          g.fillRect(Math.round(cx + Math.cos(th) * R), Math.round(cy + Math.sin(th) * R), s2, s2);
        }
    }
  }
  g.restore();
  // knees: cracked ones spark (on the legs, below the tipped body)
  const kn = Math.min(6, Math.round(((p.knees ?? 0) / Math.max(1, p.kneesMax ?? 3)) * 6));
  for (let j = 0; j < kn; j++) {
    const [kx, ky] = KNEES[j];
    const x = ox + W * kx,
      y = -(legH - (H * ky - split)) * ((legH - sink + bob + lift) / legH);
    crack(g, x - 2, y - 3, 6, j * 7);
    if (motion && (p.t * 6 + j * 0.37) % 1 < 0.3) star(g, x + 3, y - 4, 2, '#ffe28a');
  }
  // the toll: dust bursts from under its feet as it slams down
  if (cyc.toll >= 0 && cyc.toll < 0.5) {
    const a = 1 - cyc.toll / 0.5;
    drawFx(g, 'dust2', ox + W * 0.15, -1, u, { scale: 0.9 + cyc.toll * 1.4, pivot: 'b', alpha: a });
    drawFx(g, 'dust2', ox + W * 0.5, -1, u, { scale: 0.7 + cyc.toll, pivot: 'b', alpha: a * 0.8 });
    drawFx(g, 'dust2', ox + W * 0.85, -1, u, { scale: 0.9 + cyc.toll * 1.4, pivot: 'b', flip: true, alpha: a });
  }
}

function archDeath(g: G, spr: Sprite, p: BossPose, u: number, d: number) {
  const W = spr.w,
    H = spr.h;
  // the cathedral splits down the nave and the halves topple apart (no full-stage flash: photosensitivity)
  for (const side of [1, -1] as const) {
    const half = artHalf('archbishop', u, Math.PI / 2 - 0.12, H / u / 2, side, false);
    if (!half) continue;
    const t = Math.min(d, 2);
    const x = side * (0.6 * u * t + 0.2 * u * t * t);
    const y = Math.min(H * 0.04, -0.8 * u * t + 2.4 * u * t * t);
    g.save();
    g.translate(Math.round(x + half.px - half.ax), Math.round(y + half.py - half.ay));
    g.rotate(side * Math.min(1.1, t * t * 0.7));
    g.globalAlpha = Math.max(0, 1 - Math.max(0, d - 1.8) / 0.8);
    g.drawImage(half.c, -Math.round(half.px), -Math.round(half.py));
    g.restore();
  }
  g.globalAlpha = 1;
  // legs and pipes fly
  for (let i = 0; i < 7; i++) {
    const name = i === 6 ? 'archPipes' : 'archLeg';
    const vx = (hash(i * 9.1) - 0.5) * 9 * u,
      vy = -(3 + hash(i * 4.3) * 5) * u,
      gr = 12 * u;
    const x = vx * d,
      y = Math.min(0, -H * 0.4 + vy * d + 0.5 * gr * d * d);
    const sp = artBit(name, u, d * (5 + i));
    if (sp) g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
  // the heart rises, throbs and bursts
  const hs = artSprite('archHeart', u, d > 1.1 && Math.floor(d * 8) % 2 ? 'tint' : 'plain');
  if (hs && d < 1.4) {
    const sc = 1 + d * 0.5;
    g.drawImage(hs.c, Math.round(-hs.w * sc / 2), Math.round(-H * 0.5 - d * u * 0.8 - (hs.h * sc) / 2), Math.round(hs.w * sc), Math.round(hs.h * sc));
  } else if (d >= 1.4 && d < 2.2) {
    const k = (d - 1.4) / 0.8;
    for (let i = 0; i < 40; i++) {
      const a = hash(i) * Math.PI * 2,
        r = k * (1 + hash(i * 3)) * u * 1.6;
      g.fillStyle = i % 3 ? '#ff3054' : '#ffd27a';
      g.fillRect(Math.round(Math.cos(a) * r), Math.round(-H * 0.5 - 1.1 * u + Math.sin(a) * r + k * k * u), 2, 2);
    }
  }
}

// ---------- elites ----------
const CHIPS: Record<string, string[]> = {
  kennelmaster: ['plateA', 'springA', 'gear0', 'tooth1'],
  'ossuary-queen': ['tooth0', 'tooth2', 'chip0', 'chip1'],
  'foundry-abbot': ['plateB', 'gear4', 'bit3', 'plateC'],
  'market-saint': ['chip2', 'plateA', 'glass2', 'glass9'],
};
function elite(g: G, look: BossLook, p: BossPose, u: number) {
  const d = p.dying;
  if (d > 2.4) return;
  const spr = artSprite(look, u, hitMode(p))!;
  g.scale(p.facing === 1 ? 1 : -1, 1);
  if (d >= 0) {
    // cleaved on the diagonal: the top slides off and spins, the legs buckle
    for (const side of [1, -1] as const) {
      const half = artHalf(look, u, -0.55, spr.h / u / 2, side, false);
      if (!half) continue;
      const t = Math.min(d, 1.6);
      const up = side === 1;
      const x = (up ? 1.6 : 0.2) * u * t;
      const y = Math.min(up ? spr.h * 0.45 : 0, (up ? -2.5 : 0) * u * t + 7 * u * t * t * (up ? 1 : 0.15));
      g.save();
      g.translate(Math.round(half.px - half.ax + x), Math.round(half.py - half.ay + y));
      g.rotate((up ? 1 : 0.3) * Math.min(1.5, t * 2.2));
      g.globalAlpha = Math.max(0, 1 - Math.max(0, d - 1.8) / 0.6);
      g.drawImage(half.c, -Math.round(half.px), -Math.round(half.py));
      g.restore();
    }
    g.globalAlpha = 1;
    chips(g, u, 0, -spr.h * 0.5, d, 31, CHIPS[look], 9);
    return;
  }
  const second = p.phase === 'second';
  const fled = p.fled ?? -1;
  const br = Math.sin(p.t * (second ? 5 : 3)) * 0.5 + 0.5;
  let sx = 1 - br * 0.015,
    sy = 1 + br * 0.025,
    lean = second ? 0.06 : 0,
    dx = 0;
  let hitDip = 0;
  if (p.hitS >= 0 && p.hitS < 0.4) {
    // staggered: snapped back, squashed, knees dipping
    const k = 1 - p.hitS / 0.4;
    lean -= 0.36 * k * k;
    sx += 0.1 * k * k;
    sy -= 0.1 * k * k;
    dx = -Math.round(k * k * 0.22 * u);
    hitDip = 0.16 * k;
  }
  if (fled > 0) lean += Math.sin(fled * 8) * 0.1; // the limp
  // striding with the run: a heavy waddle on its leg clock
  if (p.gait !== undefined) lean += Math.sin(p.gait * Math.PI * 2) * 0.045 * Math.max(0.5, motion);
  const tremble = second && motion && Math.floor(p.t * 20) % 3 === 0 ? 1 : 0;
  g.translate(dx + tremble, 0);
  // knees buckle as the armor goes (lower body squashes)
  const legH = Math.round(spr.h * 0.3);
  const split = spr.h - legH;
  const buckle = (1 - p.armor) * 0.18 + (second ? 0.06 : 0) + hitDip;
  g.save();
  g.scale(sx, sy);
  g.transform(1, 0, -lean, 1, 0, 0);
  g.save();
  g.scale(1, 1 - buckle);
  g.drawImage(spr.c, 0, split, spr.w, legH, -spr.ax, -legH, spr.w, legH);
  g.restore();
  const sink = Math.round(legH * buckle);
  g.drawImage(spr.c, 0, 0, spr.w, split, -spr.ax, -spr.ay + sink, spr.w, split);
  const nCr = Math.round((1 - p.armor) * 6);
  for (let i = 0; i < nCr; i++) crack(g, -spr.ax + spr.w * (0.25 + hash(i * 2.3 + look.length) * 0.5), -spr.ay + sink + spr.h * (0.2 + hash(i * 4.1) * 0.35), Math.round(spr.h * 0.1), i * 13);
  g.restore();
  chips(g, u, 0, -spr.h * 0.55, p.hitS, 7 + look.length, CHIPS[look], 5);
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', 0, -spr.h * 0.55, u, { scale: 0.45, angle: Math.PI, alpha: 1 - p.hitS / 0.14 });
}

/** Before the art loads: a gold block so the fight still reads. */
function fallback(g: G, look: BossLook, pose: BossPose, u: number) {
  const big = look === 'archbishop';
  g.fillStyle = pose.hitS >= 0 && pose.hitS < 0.05 ? '#fff6e6' : '#b9832f';
  g.fillRect(Math.round(-u * (big ? 2 : 0.6)), Math.round(-u * (big ? 4 : 2.2)), Math.round(u * (big ? 4 : 1.2)), Math.round(u * (big ? 4 : 2.2)));
}
