// Ripcord foes: the procession the executioner cuts through (concept sheet 02).
// Puppet monks in porcelain masks, censer acolytes, shield-line templars in
// dirty-gold plate, iron hounds, stained-glass saints, bell-ringer brutes, and
// the set-piece props (falling masonry, hound cages, standing mirrors).
// Authored facing +x (toward the hero) around the foot point (0, 0), y up is
// negative. Thick ink outlines, flat fills, one gloss stroke per big form. No
// gradients, shadows or filters. Walk and attack cycles run off the crank.
import type { State } from '../sim/game';
import type { Kind } from '../sim/types';
import { gold, ink, ivory, red } from './art';

type G = CanvasRenderingContext2D;
type Foe = State['enemies'][number];
type Tint = (c: string) => string;
const tau = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const OL = 4;

// ---------- palette (north star: violet, cream, dirty gold, vermilion) ----------
const P = {
  porcelain: '#f8f0e4',
  cream: ivory,
  creamD: '#d8c39c',
  robe: '#4d2a7c',
  robeD: '#2f1950',
  gold: '#d49a45',
  goldD: '#8c5b22',
  goldL: '#ffd27a',
  grime: '#6b4a2a',
  iron: '#4b4a5e',
  ironD: '#2b2a3a',
  ironL: '#8a88a2',
  tabard: '#a3203a',
  lilac: '#c9a6ff',
  cyan: '#75f5fa',
  fur: '#b88a46',
  furD: '#7a5428',
  mane: '#e2343f',
  bronze: '#c9893a',
  stone: '#8a7f9a',
  stoneD: '#5a5070',
  glass: '#b6b0dc',
} as const;
const PANES = ['#3fb6c9', '#e0548a', '#f2c14e', '#7a5ee0', '#4fd18b', '#ff7a4a'];

// ---------- primitives ----------
function path(g: G, xy: ArrayLike<number>, close = true) {
  g.beginPath();
  g.moveTo(xy[0], xy[1]);
  for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  if (close) g.closePath();
}
function curve(g: G, xy: ArrayLike<number>) {
  const n = xy.length;
  g.beginPath();
  g.moveTo((xy[n - 2] + xy[0]) / 2, (xy[n - 1] + xy[1]) / 2);
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    g.quadraticCurveTo(xy[i], xy[i + 1], (xy[i] + xy[j]) / 2, (xy[i + 1] + xy[j + 1]) / 2);
  }
  g.closePath();
}
function paint(g: G, fill: string, w = OL) {
  g.fillStyle = fill;
  g.fill();
  if (w) {
    g.lineWidth = w;
    g.strokeStyle = ink;
    g.stroke();
  }
}
function shape(g: G, fill: string, w: number, ...xy: number[]) {
  path(g, xy);
  paint(g, fill, w);
}
function blob(g: G, fill: string, w: number, ...xy: number[]) {
  curve(g, xy);
  paint(g, fill, w);
}
function limb(g: G, fill: string, w: number, ...xy: number[]) {
  path(g, xy, false);
  g.strokeStyle = ink;
  g.lineWidth = w + OL * 2;
  g.stroke();
  g.strokeStyle = fill;
  g.lineWidth = w;
  g.stroke();
}
function stroke(g: G, c: string, w: number, ...xy: number[]) {
  path(g, xy, false);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function oval(g: G, x: number, y: number, rx: number, ry: number, fill: string, w = OL, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, tau);
  paint(g, fill, w);
}
function dot(g: G, x: number, y: number, r: number, c: string) {
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  g.fillStyle = c;
  g.fill();
}
function ring(g: G, x: number, y: number, rx: number, ry: number, c: string, w: number, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, tau);
  g.strokeStyle = ink;
  g.lineWidth = w + 4;
  g.stroke();
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function gloss(g: G, x: number, y: number, r: number, a0 = 3.5, a1 = 4.6, w = 3, alpha = 0.55) {
  g.beginPath();
  g.arc(x, y, r, a0, a1);
  g.strokeStyle = `rgba(255,248,230,${alpha})`;
  g.lineWidth = w;
  g.stroke();
}
function joint(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, bend: number) {
  const dx = bx - ax,
    dy = by - ay,
    d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01) || 0.01;
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const a = Math.atan2(dy, dx) - bend * Math.acos(c);
  return [ax + Math.cos(a) * l1, ay + Math.sin(a) * l1];
}
/** Jagged crack: ink zigzag, the visible "armor broke" mark. */
function crack(g: G, w: number, ...xy: number[]) {
  stroke(g, ink, w, ...xy);
}

// ---------- tints ----------
const FLASH_C = '#fff6e6';
const goldCache = new Map<string, string>();
/** Freed allies: every fill remapped onto a dirty-gold ramp by luminance (cached). */
function goldify(c: string) {
  let v = goldCache.get(c);
  if (v) return v;
  const n = parseInt(c.slice(1), 16);
  const l = (((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255;
  const k = clamp(0.25 + l * 0.9);
  const r = Math.round(mix(0x5a, 0xff, k)),
    gg = Math.round(mix(0x34, 0xe4, k)),
    b = Math.round(mix(0x14, 0x9c, k));
  v = `rgb(${r},${gg},${b})`;
  goldCache.set(c, v);
  return v;
}
const plain: Tint = (c) => c;
const flash: Tint = () => FLASH_C;

// ---------- gait ----------
/** Crank multiplier (steps per crank radian) and idle drift per kind. */
const GAIT: Record<Kind, readonly [number, number]> = {
  monk: [0.55, 1.6],
  hound: [0.9, 3],
  knight: [0.4, 1.1],
  wraith: [0.2, 1.6],
  brute: [0.32, 0.9],
  masonry: [0, 2],
  cage: [0.6, 0],
  mirror: [0, 1.2],
};

type Pose = {
  g: G;
  t: number;
  /** walk phase (radians), driven by crank revs */
  ph: number;
  /** 0..1 wind-up toward a strike, synced to the crank as the foe closes */
  atk: number;
  armor: boolean;
  f: Tint;
  id: number;
  air: number;
  /** 0..1 limp, hanging on the kill chain */
  thr: number;
  /** 0..1 hit recoil */
  hit: number;
};

const FLASH = 0.16;

/**
 * One enemy, facing the hero (left); freed allies face right in gold. (x, y)
 * is the foot point; for wraiths the parent already lifted y. A hit flashes
 * white with a squash, a recoil and a head snap.
 */
export function foe(g: G, s: State, e: Foe, x: number, y: number, scale: number, jump = 0, motion = 1) {
  const kind = e.kind;
  const since = e.hit >= 0 ? s.t - e.hit : 99;
  const hit = motion && since >= 0 && since < FLASH ? 1 - since / FLASH : 0;
  const ally = !!e.ally,
    thr = e.threaded ? 1 : 0;
  const crank = s.rev * tau;
  const [gm, gd] = GAIT[kind] ?? GAIT.monk;
  const ph = crank * gm + s.t * gd + e.id * 1.93;
  const near = ally || thr ? 0 : clamp((0.46 - e.x) / 0.18);
  const atk = near * (0.5 - 0.5 * Math.cos(crank * 0.5 + e.id));
  g.save();
  g.translate(x, y);
  g.scale(ally ? scale : -scale, scale);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (kind !== 'wraith' && kind !== 'masonry') {
    g.globalAlpha *= 0.3;
    oval(g, 4, 0, kind === 'brute' ? 40 : kind === 'hound' || kind === 'cage' ? 44 : 28, 6, ink, 0);
    g.globalAlpha /= 0.3;
  }
  if (hit) {
    g.translate(-hit * 14, 0);
    g.scale(1 + hit * 0.18, 1 - hit * 0.15);
  }
  if (thr) {
    g.translate(0, -16);
    g.rotate(-0.2 + Math.sin(s.t * 3 + e.id) * 0.06);
  }
  const p: Pose = {
    g,
    t: s.t,
    ph: thr ? s.t * 2 + e.id : ph,
    atk,
    armor: e.armor,
    f: hit > 0.35 ? flash : ally ? goldify : plain,
    id: e.id,
    air: clamp(jump / 50),
    thr,
    hit,
  };
  switch (kind) {
    case 'hound':
      hound(p);
      break;
    case 'knight':
      templar(p);
      break;
    case 'wraith':
      saint(p);
      break;
    case 'brute':
      brute(p);
      break;
    case 'masonry':
      masonry(p);
      break;
    case 'cage':
      cage(p, s.travel);
      break;
    case 'mirror':
      mirror(p);
      break;
    default:
      if (e.id % 3 === 2) acolyte(p);
      else monk(p);
  }
  if (thr) {
    // hooked through the chest on the kill chain
    stroke(g, ink, 7, -60, -84, -6, -64);
    stroke(g, P.ironL, 3.5, -60, -84, -6, -64);
    ring(g, 0, -62, 8, 11, P.ironL, 3, 0.5);
  }
  if (e.bleed > s.t) {
    for (let i = 0; i < 3; i++) {
      const k = (s.t * 2.2 + i / 3) % 1;
      dot(g, 4 + i * 7 - 10, -50 + k * 40, 3.5 * (1 - k * 0.6), red);
    }
  }
  g.restore();
}

// ---------- puppet monk ----------
function monk(p: Pose) {
  const { g, ph, f, atk, armor, thr } = p;
  const step = Math.sin(ph),
    bob = -Math.abs(step) * 7 * (1 - thr);
  for (const k of [-1, 1]) {
    const fx = step * k * 9 + k * 3,
      lift = Math.max(0, step * k) * 6;
    oval(g, fx + 4, -4 - lift - thr * 8, 8, 4.5, f(P.robeD), 3);
  }
  g.translate(0, bob);
  // marionette strings up into the dark
  g.globalAlpha *= 0.5;
  g.beginPath();
  g.moveTo(4, -100);
  g.lineTo(4, -190);
  g.moveTo(-18, -40);
  g.lineTo(-22, -190);
  g.moveTo(20, -40);
  g.lineTo(28, -190);
  g.strokeStyle = P.cream;
  g.lineWidth = 1.3;
  g.stroke();
  g.globalAlpha /= 0.5;
  const sw = step * 0.5;
  // back sleeve
  limb(g, f(P.creamD), 8, -8, -60, -18 - sw * 6, -44, -18 - sw * 8, -34);
  oval(g, -18 - sw * 8, -32, 5, 5, f(P.porcelain), 3);
  // cream bell robe, violet scapular and hem
  blob(g, f(P.cream), OL, -24, -2, -26, -36, -14, -72, 16, -72, 26, -36, 26, -2);
  shape(g, f(P.robe), 3, -6, -70, 8, -70, 10, -6, -8, -6);
  shape(g, f(P.robe), 3, -25, -1, 25, -1, 24, -11, -24, -11);
  dot(g, 18, -30, 3.5, f(red));
  dot(g, 13, -22, 2, f(red));
  // front sleeve: dangles on the walk, lifts a hooked sickle to strike
  const hx = mix(14 - sw * 6, 22, atk),
    hy = mix(-32, -100, atk);
  limb(g, f(P.creamD), 8, 8, -60, mix(18, 26, atk), mix(-46, -76, atk), hx, hy);
  stroke(g, ink, 4, hx, hy, hx + 6, hy - 18);
  g.beginPath();
  g.arc(hx + 14, hy - 18, 9, Math.PI, Math.PI * 1.9);
  g.strokeStyle = ink;
  g.lineWidth = 6;
  g.stroke();
  g.strokeStyle = f(P.ironL);
  g.lineWidth = 2.5;
  g.stroke();
  oval(g, hx, hy, 5, 5, f(P.porcelain), 3);
  if (armor) {
    // iron gorget with gold studs
    shape(g, f(P.iron), OL, -16, -70, 20, -70, 16, -58, -12, -58);
    dot(g, -6, -64, 2.2, f(gold));
    dot(g, 10, -64, 2.2, f(gold));
  }
  // violet hood and the big porcelain mask
  const nod = p.hit * -6 + thr * 8;
  g.save();
  g.translate(2, -74);
  g.rotate((nod * Math.PI) / 180);
  blob(g, f(P.robe), OL, -20, 6, -22, -20, -8, -38, 12, -36, 24, -18, 22, 6);
  oval(g, 6, -12, 13.5, 16, f(P.porcelain), OL);
  gloss(g, 4, -14, 10, 3.5, 4.6, 2.5, 0.8);
  // hollow eyes, weeping red, sorrowful brow
  oval(g, 1, -16, 3.2, 4.6, ink, 0);
  oval(g, 12, -16, 3.2, 4.6, ink, 0);
  stroke(g, ink, 2.2, -3, -23, 4, -21);
  stroke(g, ink, 2.2, 16, -23, 9, -21);
  stroke(g, f(red), 2.6, 1, -11, 0, -1);
  stroke(g, f(red), 2.6, 12, -11, 13, -3);
  stroke(g, ink, 2.2, 2, -2, 6, -4, 10, -2);
  if (!armor) {
    crack(g, 2, 14, -28, 9, -20, 14, -14, 8, -6);
    shape(g, ink, 0, 13, -28, 18, -26, 16, -22);
  }
  g.restore();
}

// ---------- censer acolyte (a monk variant) ----------
function acolyte(p: Pose) {
  const { g, ph, f, atk, armor, t, thr } = p;
  const step = Math.sin(ph),
    bob = -Math.abs(step) * 3 * (1 - thr);
  for (const k of [-1, 1]) {
    const fx = step * k * 8 + k * 2;
    shape(g, f(P.robeD), 3, fx - 6, -6, fx + 10, -6, fx + 12, 0, fx - 6, 0);
  }
  g.translate(0, bob);
  // long violet robe with cream under-sleeve and gold trim
  blob(g, f(P.robe), OL, -24, -2, -26, -44, -12, -84, 14, -86, 26, -46, 26, -2);
  stroke(g, f(P.gold), 3, -22, -6, 24, -6);
  stroke(g, f(P.gold), 3, 2, -84, 4, -8);
  if (armor) {
    shape(g, f(P.gold), OL, -12, -76, 16, -76, 18, -50, -10, -50);
    stroke(g, f(red), 3, 3, -72, 3, -54);
    stroke(g, f(red), 3, -4, -66, 10, -66);
  } else {
    shape(g, f(P.goldD), 3, -12, -76, 6, -76, 2, -68, -4, -70, -10, -62);
  }
  limb(g, f(P.cream), 7, 6, -74, 14, -66, 16, -64);
  // censer on a chain: swings with the crank, flung forward to strike
  const sw = Math.sin(ph * 0.5) * mix(0.7, 0.2, atk) + atk * 1.2;
  const cx = 20 + Math.sin(sw) * 34,
    cy = -64 + Math.cos(sw) * 34;
  // lilac smoke trailing behind the censer (cheap translucent puffs)
  g.globalAlpha *= 0.55;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.7 + i / 3 + p.id * 0.13) % 1;
    dot(g, cx - 4 - k * 22, cy - 8 - k * 40, 6 + k * 10, P.lilac);
  }
  g.globalAlpha /= 0.55;
  stroke(g, ink, 2.5, 16, -64, cx, cy - 8);
  blob(g, f(P.bronze), 3, cx - 11, cy - 2, cx, cy - 13, cx + 11, cy - 2, cx, cy + 12);
  stroke(g, f(red), 2, cx - 6, cy, cx + 6, cy);
  // deep hood, skull-white face in shadow
  const nod = thr * 0.25 - p.hit * 0.15;
  g.save();
  g.translate(2, -84);
  g.rotate(nod);
  blob(g, f(P.robe), OL, -18, 4, -22, -22, -4, -40, 16, -30, 24, -10, 20, 6);
  blob(g, ink, 0, 0, 2, -2, -18, 10, -26, 20, -12, 18, 4);
  oval(g, 11, -10, 7, 9, f(P.porcelain), 2.5);
  dot(g, 9, -12, 1.8, ink);
  dot(g, 15, -12, 1.8, ink);
  stroke(g, ink, 1.6, 9, -5, 14, -5);
  g.restore();
}

// ---------- shield-line templar ----------
function templar(p: Pose) {
  const { g, ph, f, atk, armor, thr } = p;
  const step = Math.sin(ph),
    bob = -Math.abs(step) * 4 * (1 - thr);
  for (const k of [-1, 1]) {
    const fx = step * k * 9 + k * 5;
    limb(g, f(P.goldD), 11, k * 7, -38 + bob, fx, -8);
    shape(g, f(P.gold), OL, fx - 9, -12, fx + 12, -10, fx + 14, 0, fx - 9, 0);
  }
  g.translate(0, bob);
  // sword arm behind: rests low, rises overhead on the wind-up
  g.save();
  g.translate(-14, -84);
  g.rotate(mix(0.5 + step * 0.1, -2.3, atk));
  limb(g, f(P.goldD), 11, 0, 0, 4, 26);
  stroke(g, ink, 9, 4, 26, 4, 78);
  stroke(g, f(P.ironL), 5, 4, 30, 4, 76);
  stroke(g, ink, 6, -6, 28, 14, 28);
  g.restore();
  // red tabard and barrel cuirass
  shape(g, f(P.tabard), OL, -14, -50, 16, -50, 18, -14, 1, -20, -14, -14);
  blob(g, f(P.gold), OL, -24, -44, -28, -82, -10, -98, 16, -98, 30, -82, 26, -44);
  stroke(g, f(P.goldD), 3, 2, -96, 2, -50);
  dot(g, -12, -70, 4, f(P.grime));
  dot(g, 18, -60, 3, f(P.grime));
  gloss(g, -2, -72, 20, 3.4, 4.3, 4, 0.5);
  // pauldrons with rivets
  for (const k of [-1, 1]) {
    oval(g, k * 23, -92, 16, 11, f(P.gold), OL, k * 0.2);
    dot(g, k * 23, -94, 2.2, f(P.goldD));
    gloss(g, k * 23 - 2, -92, 9, 3.6, 4.6, 2.5, 0.6);
  }
  // great helm: visor slit, breath cross, red crest
  g.save();
  g.translate(2, -98);
  g.rotate(-p.hit * 0.25 + thr * 0.3);
  const plume = Math.sin(ph - 1.1) * 5;
  blob(g, f(red), OL, -2, -26, -16 - plume, -40, -34 - plume, -34, -24, -24, -6, -20);
  shape(g, f(P.gold), OL, -12, 2, 16, 2, 18, -24, 2, -32, -12, -24);
  shape(g, ink, 0, 2, -16, 18, -16, 18, -12, 2, -12);
  stroke(g, ink, 2.5, 10, -10, 10, -2);
  stroke(g, ink, 2.5, 6, -6, 14, -6);
  if (!armor) crack(g, 2.2, 0, -30, 4, -24, -2, -18, 3, -10);
  gloss(g, 0, -14, 10, 3.5, 4.5, 2.5, 0.6);
  g.restore();
  // kite shield out front: whole while armored, split and dented once broken
  if (armor) {
    shape(g, f(P.gold), OL, 16, -104, 50, -100, 50, -56, 34, -28, 16, -56);
    shape(g, f(P.cream), 0, 21, -97, 45, -94, 45, -58, 34, -36, 21, -58);
    stroke(g, f(red), 6, 33, -94, 33, -40);
    stroke(g, f(red), 6, 22, -76, 44, -76);
    gloss(g, 30, -82, 14, 3.5, 4.3, 3, 0.55);
  } else {
    shape(g, f(P.goldD), OL, 16, -104, 50, -100, 50, -84, 40, -78, 32, -86, 24, -74, 16, -80);
    stroke(g, f(red), 5, 33, -98, 33, -84);
    crack(g, 2.2, 28, -102, 31, -94, 26, -88);
    // spare hand where the shield used to be
    limb(g, f(P.goldD), 10, 16, -78, 28, -64, 36, -66);
  }
}

// ---------- iron hound ----------
function hound(p: Pose) {
  const { g, ph, f, armor, air, thr } = p;
  const body = P.iron,
    dark = P.ironD;
  const bound = Math.sin(ph),
    lift = Math.max(0, -Math.cos(ph)) * 6 * (1 - thr) + air * 10;
  const legs: Array<[number, number]> = [
    [-30, 0],
    [-22, 0.6],
    [24, Math.PI],
    [32, Math.PI + 0.6],
  ];
  const draw = (i: number) => {
    const [hx, off] = legs[i];
    const q = ph + off,
      fx = hx + Math.sin(q) * 16 * (1 - thr),
      fy = -Math.max(0, -Math.cos(q)) * 12 - air * 16 - thr * 10;
    const [kx, ky] = joint(hx, -38 - lift, fx, fy, 22, 22, i < 2 ? -1 : 1);
    limb(g, f(i % 2 ? body : dark), 7, hx, -38 - lift, kx, ky, fx, fy);
    shape(g, f(P.ironL), 2.5, fx - 4, fy - 5, fx + 9, fy - 3, fx + 10, fy + 1, fx - 4, fy + 1);
  };
  draw(1);
  draw(3);
  g.translate(0, -lift);
  // chain tail
  for (let k = 0; k < 3; k++) {
    const tx = -42 - k * 8,
      ty = -50 - k * 4 + Math.sin(ph * 1.3 - k) * 4;
    ring(g, tx, ty, 4, 3, f(P.gold), 2);
  }
  // plated barrel body
  blob(g, f(body), OL, -42, -46, -30, -64, 8, -64, 32, -60, 40, -42, 6, -32, -36, -34);
  if (armor) {
    // spiked saddle plate, gold rivets
    shape(g, f(P.ironL), OL, -32, -60, 28, -62, 22, -48, -28, -46);
    for (let i = 0; i < 4; i++) {
      const sx = -26 + i * 15;
      shape(g, f(P.ironL), 3, sx - 5, -61, sx + 1, -78 - (i % 2) * 5, sx + 6, -61);
      dot(g, sx + 1, -54, 2.2, f(gold));
    }
    gloss(g, -2, -50, 22, 3.6, 4.4, 3, 0.5);
  } else {
    // plates torn off: coil springs and a ragged plate stub
    for (let i = 0; i < 3; i++) {
      const sx = -22 + i * 16;
      stroke(g, f(P.gold), 2.5, sx, -46, sx + 5, -50, sx - 1, -54, sx + 5, -58, sx - 1, -62, sx + 4, -66);
    }
    shape(g, f(P.ironL), 3, 18, -62, 30, -60, 26, -50, 20, -54);
    crack(g, 2, 20, -60, 24, -55);
  }
  // collar
  ring(g, 30, -50, 5, 11, f(P.gold), 3, 0.3);
  // wolf head with snapping jaw (opens wide on the wind-up)
  const snap = Math.max(0, Math.sin(ph * 2)) * 0.35 + p.atk * 0.35 + thr * 0.4;
  g.save();
  g.translate(36, -56);
  g.rotate(-0.1 + bound * 0.08 - p.hit * 0.3 + thr * 0.5);
  g.save();
  g.rotate(snap);
  shape(g, f(dark), OL, 0, 4, 34, 6, 30, 13, 2, 13);
  for (let t = 0; t < 4; t++) shape(g, f(P.cream), 1.5, 9 + t * 6, 5, 12 + t * 6, 5, 10.5 + t * 6, 1);
  g.restore();
  shape(g, f(body), OL, -10, 4, -8, -14, 4, -22, 18, -16, 40, -6, 40, 4, 10, 8);
  shape(g, f(P.ironL), 3, -4, -14, -2, -34, 8, -20);
  shape(g, f(P.ironL), 3, 6, -18, 12, -32, 16, -16);
  dot(g, 40, -3, 3.5, ink);
  oval(g, 18, -8, 4.5, 3, ink, 0);
  dot(g, 19, -8, 2.3, f(red));
  for (let t = 0; t < 4; t++) shape(g, f(P.cream), 1.5, 15 + t * 6, 3, 18 + t * 6, 3, 16.5 + t * 6, 8);
  gloss(g, 10, -4, 12, 3.6, 4.6, 2.5, 0.5);
  g.restore();
  g.translate(0, lift);
  draw(0);
  draw(2);
}

// ---------- stained-glass saint (floats; parent lifts y) ----------
/** Leaded panes inside the robe: [colour index, x, y, ...] triangles/quads. */
const SAINT_PANES: ReadonlyArray<readonly number[]> = [
  [0, -18, -10, -6, -10, -10, -40, -22, -34],
  [1, -6, -10, 8, -10, 2, -42, -10, -40],
  [2, 8, -10, 20, -10, 18, -36, 2, -42],
  [3, -22, -34, -10, -40, -4, -66, -16, -60],
  [4, -10, -40, 2, -42, 6, -68, -4, -66],
  [5, 2, -42, 18, -36, 14, -62, 6, -68],
];
function saint(p: Pose) {
  const { g, t, f, atk, armor, ph, thr } = p;
  g.translate(0, Math.sin(ph) * 4);
  g.scale(1.3, 1.3);
  // cyan halo behind the head
  ring(g, 4, -92, 18, 18, f(P.cyan), 3.5);
  // glass robe: pointed-arch window shape with tapering shard hem
  const hem: number[] = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    hem.push(mix(24, -26, u), 2 + (i % 2 ? -8 : 6) + Math.sin(t * 6 + i * 1.7) * 3 * (1 - thr));
  }
  shape(g, f('#24344e'), OL, ...hem, -26, -40, -18, -66, 4, -78, 24, -64, 26, -36);
  for (let i = 0; i < SAINT_PANES.length; i++) {
    const q = SAINT_PANES[i];
    if (!armor && (i === 1 || i === 5)) {
      // shattered pane: dark hole
      path(g, q.slice(1));
      paint(g, ink, 2.5);
      continue;
    }
    path(g, q.slice(1));
    paint(g, f(PANES[q[0]]), 2.5);
  }
  if (!armor) crack(g, 2, 14, -60, 6, -46, 12, -30, 6, -14);
  else gloss(g, -6, -40, 22, 3.5, 4.4, 3, 0.45);
  // arms: one blessing, both reaching with a glass blade on the wind-up
  const r = atk;
  limb(g, f('#c8d4f0'), 5, 10, -66, mix(18, 32, r), mix(-80, -70, r), mix(16, 48, r), mix(-96, -64, r));
  shape(g, f(P.cyan), 2.5, mix(16, 48, r), mix(-96, -64, r), mix(20, 66, r), mix(-110, -70, r), mix(24, 56, r), mix(-96, -58, r));
  limb(g, f('#c8d4f0'), 5, -10, -64, -18, -50, -14, -40);
  // pale downcast face with a lead-line outline
  g.save();
  g.translate(4, -86);
  g.rotate(-p.hit * 0.3 + thr * 0.4);
  blob(g, f('#dcd6ee'), OL, -10, -10, 0, -16, 12, -10, 12, 6, 2, 12, -8, 6);
  stroke(g, ink, 2, 0, -2, 4, -1);
  stroke(g, ink, 2, 7, -2, 11, -1);
  stroke(g, ink, 1.8, 3, 6, 8, 6);
  stroke(g, f(P.cyan), 1.5, 1, 1, 1, 5);
  blob(g, f(P.robe), OL, -12, 10, -16, -12, -4, -22, 10, -18, -4, -12, -8, 6);
  g.restore();
}

// ---------- bell-ringer brute ----------
function brute(p: Pose) {
  const { g, ph, f, atk, armor, thr, t } = p;
  const step = Math.sin(ph),
    bob = -Math.abs(step) * 5 * (1 - thr);
  for (const k of [-1, 1]) {
    const fx = step * k * 12 + k * 12;
    limb(g, f(P.furD), 16, k * 13, -36 + bob, fx, -10);
    shape(g, f(P.fur), OL, fx - 13, -12, fx + 13, -12, fx + 15, 0, fx - 13, 0);
    for (let c = 0; c < 3; c++) dot(g, fx + 10 + c * 2, -2 - c, 1.8, f(P.cream));
  }
  g.translate(0, bob);
  g.rotate(step * 0.05);
  // back arm: a clenched fist
  limb(g, f(P.furD), 15, -28, -96, -38, -74, -34, -56);
  oval(g, -34, -54, 9, 8, f(P.furD), OL);
  // furry gut, belt, chest plate
  blob(g, f(P.fur), OL, -36, -32, -46, -80, -18, -112, 24, -110, 46, -72, 38, -28);
  blob(g, f('#d9b06e'), 3, -14, -40, -18, -72, 10, -80, 28, -60, 22, -36);
  shape(g, f(P.ironD), 3, -38, -42, 40, -40, 40, -32, -36, -34);
  shape(g, f(P.gold), 3, -2, -44, 10, -44, 10, -30, -2, -30);
  if (armor) {
    shape(g, f(P.gold), OL, -26, -100, 28, -100, 32, -78, -22, -76);
    for (let i = 0; i < 4; i++) dot(g, -18 + i * 15, -88, 2.2, f(P.goldD));
    for (const k of [-1, 1]) {
      oval(g, k * 28, -100, 18, 13, f(P.gold), OL, k * 0.25);
      for (let s2 = 0; s2 < 2; s2++) shape(g, f(P.goldL), 2.5, k * (20 + s2 * 12) - 3, -110, k * (22 + s2 * 12), -124, k * (20 + s2 * 12) + 3, -110);
    }
    gloss(g, 0, -88, 24, 3.6, 4.3, 3, 0.5);
  } else {
    // one pauldron sheared off, chest plate cracked to a stub
    shape(g, f(P.goldD), OL, -26, -100, 6, -100, 0, -90, -8, -94, -20, -80);
    crack(g, 2, -10, -100, -6, -92);
    oval(g, -28, -100, 18, 13, f(P.gold), OL, -0.25);
  }
  // wolf-gold head: red mane, snarl, tiny mean eyes
  g.save();
  g.translate(6, -112);
  g.rotate(-p.hit * 0.25 + thr * 0.35);
  for (let i = 0; i < 4; i++) shape(g, f(P.mane), 2.5, -14 + i * 6, -10, -18 + i * 5, -30 - (i % 2) * 6, -8 + i * 6, -14);
  blob(g, f(P.fur), OL, -14, 6, -14, -16, 6, -20, 22, -8, 24, 8, 4, 14);
  shape(g, f('#d9b06e'), 3, 8, 0, 26, -2, 28, 8, 10, 10);
  dot(g, 27, 1, 2.8, ink);
  oval(g, 10, -8, 3.5, 2.5, ink, 0);
  dot(g, 11, -8, 1.5, f(red));
  stroke(g, ink, 3, 5, -13, 15, -10);
  shape(g, f(P.cream), 1.5, 14, 8, 17, 8, 15.5, 3);
  shape(g, f(P.cream), 1.5, 21, 8, 24, 8, 22.5, 3);
  g.restore();
  // the floating halo (rolls away as debris on death)
  ring(g, 6 + Math.sin(t * 2) * 2, -146, 16, 5, f(P.goldL), 3.5, 0.12);
  // front arm swings the great bell on its chain with the crank, heaves it up to strike
  const sw = Math.sin(ph * 0.5) * mix(0.45, 0.1, atk) - atk * 2.1;
  const hx = mix(40, 34, atk),
    hy = mix(-62, -104, atk);
  const bx = hx + Math.sin(sw) * 34,
    by = hy + Math.cos(sw) * 34;
  limb(g, f(P.fur), 15, 26, -94, mix(38, 30, atk), mix(-76, -112, atk), hx, hy);
  stroke(g, ink, 6, hx, hy, bx, by);
  stroke(g, f(P.ironL), 2.5, hx, hy, bx, by);
  oval(g, hx, hy, 9, 9, f(P.furD), OL);
  g.save();
  g.translate(bx, by);
  g.rotate(-sw);
  shape(g, f(P.bronze), OL, -12, -2, 12, -2, 16, 20, 25, 30, -25, 30, -16, 20);
  stroke(g, f(P.goldD), 3, -20, 24, 20, 24);
  stroke(g, f(P.goldL), 3, -8, 4, -12, 20);
  oval(g, 0, 34, 5, 5, f(P.ironD), 3);
  g.restore();
}

// ---------- props ----------
function masonry(p: Pose) {
  const { g, f, armor, t, id, hit } = p;
  g.rotate(Math.sin(t * 2 + id) * 0.03);
  // falling dust
  g.globalAlpha *= 0.35;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.9 + i / 3 + id * 0.17) % 1;
    dot(g, -30 + i * 30, -70 - k * 50, 3 + k * 4, P.creamD);
  }
  g.globalAlpha /= 0.35;
  shape(g, f(P.stoneD), OL, -36, 0, 40, 0, 40, -60, 30, -68, -28, -68, -36, -60);
  shape(g, f(P.stone), 0, -32, -4, 30, -4, 30, -58, -32, -58);
  stroke(g, f(P.stoneD), 2.5, -32, -34, 30, -34);
  stroke(g, f(P.stoneD), 2.5, -4, -58, -4, -34);
  stroke(g, f(P.stoneD), 2.5, 12, -34, 12, -4);
  // carved gargoyle grimace, eyes burning vermilion
  shape(g, ink, 0, -16, -46, -4, -42, -16, -40);
  shape(g, ink, 0, 22, -46, 10, -42, 22, -40);
  dot(g, -11, -43, 2, f(red));
  dot(g, 17, -43, 2, f(red));
  shape(g, ink, 0, -14, -22, 20, -22, 16, -14, 10, -18, 3, -12, -3, -18, -10, -14);
  if (armor) {
    stroke(g, ink, 8, -36, -50, 40, -50);
    stroke(g, f(P.iron), 4, -36, -50, 40, -50);
    stroke(g, ink, 8, -36, -12, 40, -12);
    stroke(g, f(P.iron), 4, -36, -12, 40, -12);
    for (const x of [-28, 4, 32]) {
      dot(g, x, -50, 2.2, f(gold));
      dot(g, x, -12, 2.2, f(gold));
    }
  } else {
    crack(g, 2.5, 30, -68, 22, -50, 28, -38, 18, -20, 24, -2);
    shape(g, ink, 0, 40, -60, 40, -44, 30, -60);
  }
  if (hit) gloss(g, -6, -32, 26, 3.5, 4.3, 3, 0.6);
}

function cage(p: Pose, travel: number) {
  const { g, f, armor, t, id, atk } = p;
  // wheels roll with the ground
  for (const wx of [-26, 28]) {
    oval(g, wx, -10, 10, 10, f(P.ironD), OL);
    const a = travel * 6 + wx;
    stroke(g, f(P.ironL), 2.5, wx + Math.cos(a) * 8, -10 + Math.sin(a) * 8, wx - Math.cos(a) * 8, -10 - Math.sin(a) * 8);
  }
  shape(g, f(P.goldD), OL, -42, -14, 44, -14, 44, -22, -42, -22);
  // the caged hound: glowing eyes and gold collar behind the bars
  const lunge = Math.max(0, Math.sin(t * 5 + id)) * 4 + atk * 4;
  blob(g, ink, 0, -36, -22, -38, -70, 2, -92, 40, -70, 40, -22);
  blob(g, f(P.ironD), 3, -24 + lunge, -24, -26, -50, -6 + lunge, -64, 18 + lunge, -60, 28 + lunge, -40, 18 + lunge, -24);
  oval(g, 14 + lunge, -54, 3.5, 2.5, f(red), 0);
  oval(g, 22 + lunge, -54, 3, 2.2, f(red), 0);
  ring(g, 8 + lunge, -42, 4, 9, f(P.gold), 2.5, 0.3);
  // dome and bars
  g.beginPath();
  g.moveTo(-40, -22);
  g.lineTo(-40, -66);
  g.quadraticCurveTo(-40, -96, 2, -98);
  g.quadraticCurveTo(42, -96, 42, -66);
  g.lineTo(42, -22);
  g.strokeStyle = ink;
  g.lineWidth = 10;
  g.stroke();
  g.strokeStyle = f(P.iron);
  g.lineWidth = 5;
  g.stroke();
  const bend = armor ? 0 : 10;
  for (let i = 0; i < 5; i++) {
    const bx = -26 + i * 14,
      bow = i >= 3 ? bend * (i - 2) * 0.6 : 0;
    g.beginPath();
    g.moveTo(bx, -22);
    g.quadraticCurveTo(bx + bow * 2, -56, bx, i === 2 ? -98 : -92);
    g.strokeStyle = ink;
    g.lineWidth = 7;
    g.stroke();
    g.strokeStyle = f(P.ironL);
    g.lineWidth = 3;
    g.stroke();
  }
  ring(g, 2, -104, 6, 6, f(P.iron), 3);
  if (armor) {
    stroke(g, ink, 6, -40, -60, 42, -44);
    stroke(g, f(P.goldD), 3, -40, -60, 42, -44);
    shape(g, f(P.gold), 3, 30, -52, 44, -52, 44, -38, 30, -38);
    g.beginPath();
    g.arc(37, -52, 5, Math.PI, tau);
    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.stroke();
    dot(g, 37, -46, 1.8, ink);
  }
}

function mirror(p: Pose) {
  const { g, f, armor, t, id } = p;
  // clawed feet and gilt frame with an arched crown
  for (const k of [-1, 1]) shape(g, f(P.goldD), 3, k * 22 - 8, 0, k * 22 + 8, 0, k * 18, -14);
  g.beginPath();
  g.moveTo(-30, -10);
  g.lineTo(-30, -96);
  g.quadraticCurveTo(-30, -130, 0, -138);
  g.quadraticCurveTo(30, -130, 30, -96);
  g.lineTo(30, -10);
  g.closePath();
  paint(g, f(P.gold), OL);
  g.beginPath();
  g.moveTo(-22, -18);
  g.lineTo(-22, -94);
  g.quadraticCurveTo(-22, -120, 0, -126);
  g.quadraticCurveTo(22, -120, 22, -94);
  g.lineTo(22, -18);
  g.closePath();
  paint(g, f(P.glass), 3);
  // the executioner's reflection, hooded and dim
  g.globalAlpha *= 0.5;
  blob(g, P.robeD, 0, -10, -18, -12, -64, -4, -92, 8, -94, 14, -64, 12, -18);
  dot(g, 2, -84, 2, red);
  g.globalAlpha /= 0.5;
  // sweeping sheen
  const k = (t * 0.35 + id * 0.3) % 1;
  g.globalAlpha *= 0.55;
  stroke(g, '#ffffff', 4, mix(-30, 30, k) - 8, -30, mix(-30, 30, k) + 8, -70);
  g.globalAlpha /= 0.55;
  dot(g, 0, -132, 4, f(red));
  stroke(g, f(P.goldL), 2.5, -26, -96, -26, -20);
  if (!armor) {
    crack(g, 2.2, 6, -74, -14, -96, 6, -74, 18, -104, 6, -74, -18, -52, 6, -74, 16, -30);
    shape(g, ink, 0, 6, -74, 18, -86, 20, -70);
  }
}

// ---------- death debris hooks ----------
export type DebrisShape = 'shard' | 'spring' | 'plate' | 'gear' | 'glass' | 'halo' | 'stone' | 'bar' | 'smoke' | 'cloth';
export type DebrisPart = {
  shape: DebrisShape;
  /** fill colour; the gib pool can tint it gold for allies */
  color: string;
  /** rough radius in figure units (multiply by the foe scale) */
  size: number;
  /** how many of these a full death throws */
  count: number;
  /** rolls along the floor instead of bouncing to rest (the brute's halo) */
  roll?: boolean;
};
const DEBRIS: Record<Kind | 'acolyte', readonly DebrisPart[]> = {
  monk: [
    { shape: 'shard', color: P.porcelain, size: 7, count: 6 },
    { shape: 'spring', color: P.gold, size: 6, count: 2 },
    { shape: 'cloth', color: P.robe, size: 9, count: 2 },
  ],
  acolyte: [
    { shape: 'smoke', color: P.lilac, size: 14, count: 3 },
    { shape: 'cloth', color: P.robe, size: 10, count: 3 },
    { shape: 'gear', color: P.gold, size: 5, count: 3 },
  ],
  knight: [
    { shape: 'plate', color: P.gold, size: 10, count: 4 },
    { shape: 'gear', color: P.goldD, size: 6, count: 3 },
    { shape: 'spring', color: P.gold, size: 6, count: 2 },
  ],
  hound: [
    { shape: 'plate', color: P.iron, size: 9, count: 3 },
    { shape: 'spring', color: P.gold, size: 6, count: 3 },
    { shape: 'gear', color: P.ironL, size: 5, count: 2 },
  ],
  wraith: [{ shape: 'glass', color: PANES[0], size: 7, count: 10 }],
  brute: [
    { shape: 'halo', color: P.goldL, size: 14, count: 1, roll: true },
    { shape: 'plate', color: P.gold, size: 11, count: 3 },
    { shape: 'cloth', color: P.fur, size: 10, count: 3 },
  ],
  masonry: [
    { shape: 'stone', color: P.stone, size: 10, count: 6 },
    { shape: 'smoke', color: P.creamD, size: 14, count: 2 },
  ],
  cage: [
    { shape: 'bar', color: P.ironL, size: 12, count: 4 },
    { shape: 'gear', color: P.gold, size: 6, count: 2 },
  ],
  mirror: [
    { shape: 'glass', color: P.glass, size: 8, count: 9 },
    { shape: 'plate', color: P.gold, size: 9, count: 2 },
  ],
};
/**
 * Death debris recipe for a foe: which pieces, in what colours, how many. The
 * gib pool (effects.ts) draws each with `drawDebris`. Saint glass cycles the
 * pane colours by index (`debrisColor`). Pass `id` to pick the monk variant.
 */
export function foeDebris(kind: Kind, id = 0): readonly DebrisPart[] {
  if (kind === 'monk' && id % 3 === 2) return DEBRIS.acolyte;
  return DEBRIS[kind] ?? DEBRIS.monk;
}
/** The i-th piece's colour: stained glass cycles its panes; others keep theirs. */
export function debrisColor(part: DebrisPart, i: number) {
  return part.shape === 'glass' && part.color === PANES[0] ? PANES[i % PANES.length] : part.color;
}
/** One debris piece centred on (0, 0) at size r, rotated by spin. Cheap: ≤ 2 paths. */
export function drawDebris(g: G, shape: DebrisShape, color: string, r: number, spin = 0) {
  g.save();
  g.rotate(spin);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const w = Math.max(1.5, r * 0.3);
  switch (shape) {
    case 'shard':
      shape4(g, color, w, -r, -r * 0.4, r * 0.2, -r, r, r * 0.1, -r * 0.2, r * 0.8);
      break;
    case 'glass':
      shape4(g, color, w * 0.7, 0, -r, r * 0.5, 0, 0, r * 1.2, -r * 0.4, 0);
      break;
    case 'plate':
      g.beginPath();
      g.arc(0, 0, r, Math.PI, tau);
      g.closePath();
      paint(g, color, w);
      break;
    case 'gear':
      g.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * tau,
          q = i % 2 ? r * 0.7 : r;
        g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
      }
      g.closePath();
      paint(g, color, w * 0.6);
      dot(g, 0, 0, r * 0.3, ink);
      break;
    case 'spring':
      stroke(g, ink, w + 2.5, -r, 0, -r * 0.6, -r * 0.6, -r * 0.2, r * 0.6, r * 0.2, -r * 0.6, r * 0.6, r * 0.6, r, 0);
      stroke(g, color, w, -r, 0, -r * 0.6, -r * 0.6, -r * 0.2, r * 0.6, r * 0.2, -r * 0.6, r * 0.6, r * 0.6, r, 0);
      break;
    case 'halo':
      ring(g, 0, 0, r, r, color, Math.max(2.5, r * 0.25));
      break;
    case 'stone':
      shape4(g, color, w, -r, -r * 0.7, r * 0.8, -r, r, r * 0.6, -r * 0.6, r);
      break;
    case 'bar':
      stroke(g, ink, w + 4, -r, 0, r, 0);
      stroke(g, color, w + 1, -r, 0, r, 0);
      break;
    case 'smoke':
      g.globalAlpha *= 0.45;
      dot(g, 0, 0, r, color);
      g.globalAlpha /= 0.45;
      break;
    case 'cloth':
      shape4(g, color, w, -r, -r * 0.3, r * 0.6, -r * 0.7, r, r * 0.4, -r * 0.4, r * 0.6);
      break;
  }
  g.restore();
}
function shape4(g: G, c: string, w: number, ...xy: number[]) {
  path(g, xy);
  paint(g, c, w);
}
