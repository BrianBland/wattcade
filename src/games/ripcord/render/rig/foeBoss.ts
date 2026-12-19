// RIPCORD v3 Bestiary: bosses in the pixel stage. The Archbishop is the gold cathedral on insect legs (cutout from
// the Grok sheet): it scuttles on two shear-animated leg slices, slumps onto cracked knees, its heart swells as the
// armor falls, burst pipes vent steam, the tiny furious priest rides the porch, hits flash it white, shake it and
// knock gold plates off, and it dies split in two with legs and pipes flying. Elites (concept 19 cutouts) breathe,
// crack, buckle and recoil, and are cleaved like the commons. Drawn at the origin (feet), `u` art px per unit.
import type { BossView } from '../../sim/boss';
import { hasArt } from './foeArt';
import { drawFx } from './fxAtlas';
import { artBit, artHalf, artSprite, type Sprite } from './foeSprites';

type G = CanvasRenderingContext2D;
export type BossLook = 'archbishop' | 'kennelmaster' | 'ossuary-queen' | 'foundry-abbot' | 'market-saint';
export type BossPose = {
  t: number;
  /** 0..1 armor left. */
  armor: number;
  /** 0..1 slump onto the knees (Archbishop). */
  slump: number;
  /** Seconds since the last hit landed (-1 none recent). */
  hitS: number;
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
};

let motion = 1;
export const setBossMotion = (m: number) => void (motion = m);

/** Map the sim's view to a pose. `hitAt` = sim time of the latest blow on the boss (an fx), else -1. */
export function bossPoseOf(v: BossView, t: number, hitAt = -1, facing: 1 | -1 = -1): BossPose {
  return {
    t,
    armor: v.armor,
    slump: v.slump,
    hitS: hitAt >= 0 && t - hitAt < 0.8 ? t - hitAt : -1,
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
  const flash = motion > 0 && p.hitS >= 0 && p.hitS < 0.07;
  const spr = artSprite('archbishop', u, flash ? 'flash' : 'plain')!;
  const W = spr.w,
    H = spr.h;
  const ox = -spr.ax,
    oy = -spr.ay;
  g.scale(p.facing === 1 ? -1 : 1, 1); // the sheet faces left (bell trailing on the right)
  if (d >= 0) return archDeath(g, spr, p, u, d);
  // hit: shake and lurch back; the toll slams it down with a shudder
  const cyc = p.slump > 0.6 ? { rear: 0, toll: -1 } : archCycle(p.t);
  const tollShake = cyc.toll >= 0 && cyc.toll < 0.25 ? Math.round(Math.sin(cyc.toll * 70) * 2 * (1 - cyc.toll / 0.25)) : 0;
  const shake = motion ? (p.hitS >= 0 && p.hitS < 0.2 ? Math.round(Math.sin(p.hitS * 90) * 2 * (1 - p.hitS / 0.2)) : tollShake) : 0;
  // idle: a slow scuttle in place (8 drawn steps per cycle); it holds still while rearing
  const ph = (Math.floor(p.t * 1.1 * 8) / 8) * Math.PI * 2 * (1 - cyc.rear);
  const legH = Math.round(H * 0.34);
  const split = H - legH;
  const sl = p.slump;
  // rearing: the facade rises on straightened legs (the telegraph), then drops onto them
  const lift = Math.round(cyc.rear * H * 0.07 * Math.max(0.35, motion));
  const bob = Math.round(Math.abs(Math.sin(ph)) * 2 * (1 - sl)) * motion + lift;
  const kneel = p.hitS >= 0 && p.hitS < 0.4 ? (1 - p.hitS / 0.4) * 0.18 : 0; // a blow buckles the knees
  const sink = Math.round((sl * 0.38 + kneel) * legH);
  g.translate(shake, 0);
  // legs: two slices (front/back halves) scuttling in opposite phase; slumped legs squash and splay
  const k = Math.sin(ph) * 0.14 * (1 - sl * 0.7) * motion;
  const tollSquash = cyc.toll >= 0 && cyc.toll < 0.18 ? 0.08 * (1 - cyc.toll / 0.18) * motion : 0;
  // straightened legs reach the raised facade exactly (plus a pixel of overlap: no seam)
  const sy = 1 - sl * 0.38 - kneel - tollSquash + (lift ? (lift + 1) / Math.max(1, legH) : 0);
  for (const side of [0, 1]) {
    const sx0 = side ? W >> 1 : 0,
      sw = side ? W - (W >> 1) : W >> 1;
    const kk = (side ? -k : k) + (side ? 0.22 : -0.22) * sl;
    g.save();
    g.translate(0, 0);
    g.scale(1, sy);
    g.transform(1, 0, -kk, 1, -kk * legH, 0);
    g.drawImage(spr.c, sx0, split, sw, legH, ox + sx0, -legH, sw, legH);
    g.restore();
  }
  // body
  const by = sink - bob;
  g.drawImage(spr.c, 0, 0, W, split, ox, oy + by, W, split);
  // armor cracks spread over the facade as the plates go
  const nCr = Math.round((1 - p.armor) * 9);
  for (let i = 0; i < nCr; i++) crack(g, ox + W * (0.18 + hash(i * 3.1) * 0.64), oy + by + H * (0.2 + hash(i * 5.7) * 0.3), Math.round(H * 0.12), i * 11);
  // knees: cracked ones spark
  const kn = Math.min(6, Math.round(((p.knees ?? 0) / Math.max(1, p.kneesMax ?? 3)) * 6));
  for (let j = 0; j < kn; j++) {
    const [kx, ky] = KNEES[j];
    const x = ox + W * kx,
      y = -legH + (H * ky - split) * sy;
    crack(g, x - 2, y - 3, 6, j * 7);
    if (motion && (p.t * 6 + j * 0.37) % 1 < 0.3) star(g, x + 3, y - 4, 2, '#ffe28a');
  }
  // the heart: swells and glows as it is exposed
  const heart = p.heart ?? 1 - p.armor;
  const hs = artSprite('archHeart', u, flash ? 'flash' : 'plain');
  if (hs) {
    // the telegraph: the heart races and its ring of light swells
    const beat = Math.sin(p.t * (5 + heart * 4 + cyc.rear * 14)) > 0.6 ? 1 : 0;
    const sc = 0.7 + heart * 0.45 + beat * 0.08 + cyc.rear * 0.12;
    const hx = ox + W * HEART[0],
      hy = oy + by + H * HEART[1];
    g.fillStyle = cyc.rear > 0.5 ? '#ffd0dc' : '#ff3054';
    const R = Math.round(hs.w * sc * (0.75 + cyc.rear * 0.9));
    // a dotted ring: fewer dots when faint (no translucency); fat dots while it rears
    const dots = Math.round(8 + (heart + cyc.rear) * 16);
    const d = cyc.rear > 0.4 ? 2 : 1;
    for (let a = 0; a < dots; a++) {
      const th = (a / dots) * Math.PI * 2 + p.t * 0.6;
      g.fillRect(Math.round(hx + Math.cos(th) * R), Math.round(hy + Math.sin(th) * R), d, d);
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
      g.fillStyle = age < 0.5 ? '#f4e9ff' : '#ad88de';
      g.globalAlpha = 1 - age;
      g.fillRect(Math.round(x + Math.sin(age * 6 + i) * 2 - r), Math.round(y - age * H * 0.25 - r), r * 2, r * 2);
    }
    g.globalAlpha = 1;
  }
  // the tiny furious priest on the porch
  const pr = artSprite('archPriest', u, flash ? 'flash' : 'plain');
  if (pr) {
    const shakeFist = Math.floor(p.t * 6) % 2;
    g.drawImage(pr.c, Math.round(ox + W * 0.16 - pr.ax), Math.round(oy + by + H * 0.6 - pr.ay - shakeFist));
  }
  chips(g, u, ox + W * 0.5, oy + by + H * 0.45, p.hitS, 17, ['plateA', 'plateC', 'bit0', 'gear2'], 6);
  // a blow throws pixel impact sparks off the facade (never the white crosshair flare)
  if (motion && p.hitS >= 0 && p.hitS < 0.14) drawFx(g, 'sparks2', ox + W * 0.42, oy + by + H * 0.45, u, { scale: 0.55, angle: Math.PI + (p.t * 7) % 1, alpha: 1 - p.hitS / 0.14 });
  // the toll: dust bursts from under its feet as it slams down
  if (cyc.toll >= 0 && cyc.toll < 0.45) {
    const a = 1 - cyc.toll / 0.45;
    drawFx(g, 'dust2', ox + W * 0.2, -1, u, { scale: 0.7 + cyc.toll, pivot: 'b', alpha: a });
    drawFx(g, 'dust2', ox + W * 0.8, -1, u, { scale: 0.7 + cyc.toll, pivot: 'b', flip: true, alpha: a });
  }
}

function archDeath(g: G, spr: Sprite, p: BossPose, u: number, d: number) {
  const W = spr.w,
    H = spr.h;
  // magenta flash field on the blow, then the cathedral splits down the nave and the halves topple apart
  if (d < 0.12 && motion) {
    g.fillStyle = '#ff4aa8';
    g.globalAlpha = 0.5 * (1 - d / 0.12);
    g.fillRect(-4096, -4096, 8192, 8192);
    g.globalAlpha = 1;
  }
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
  const hs = artSprite('archHeart', u, d > 1.1 && Math.floor(d * 20) % 2 ? 'flash' : 'plain');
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
  const flash = motion > 0 && p.hitS >= 0 && p.hitS < 0.07;
  const spr = artSprite(look, u, flash ? 'flash' : 'plain')!;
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
