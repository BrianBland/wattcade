// RIPCORD v3 Bestiary: pose painters for every foe kind (pure; draws into a `Pix`). Each kind is a skeleton posed per
// animation frame and dressed in pixel materials (concept sheet 02: puppet monk, censer acolyte, shield templar, iron
// hound, stained-glass saint, bell-ringer brute; plus the masonry, cage and mirror props). Units: 1 u = hero height,
// x forward (toward the hero after the facing flip), y DOWN, feet at the origin.
import type { Kind } from '../../sim/types';
import { M, Pix } from './foePix';

export type Anim = 'idle' | 'walk' | 'attack' | 'flinch' | 'launched' | 'dead';
export const FRAMES: Record<Anim, number> = { idle: 4, walk: 8, attack: 6, flinch: 2, launched: 4, dead: 1 };
/** Drawn kind: the sim's kinds plus the monk's censer-acolyte variant. */
export type Look = Kind | 'acolyte';
export type Pose = { anim: Anim; f: number; armor: boolean; id: number };
/** Sprite box in units: width, height and the feet anchor's x from the box's left edge. `mid` = torso centre height. */
export type Spec = { w: number; h: number; ax: number; mid: number; head: [number, number]; paint(p: Pix, o: Pose): void };

const tau = Math.PI * 2;
const sin = Math.sin,
  cos = Math.cos;

// ---------- humanoid skeleton ----------
type Sk = {
  bob: number; // body drop (units, + down)
  lean: number; // torso lean (+ forward)
  tilt: number; // extra head tilt
  aF: [number, number]; // front arm: shoulder angle from straight down (+ forward), elbow bend
  aB: [number, number];
  lF: number; // front foot x
  lB: number;
  lift: number; // front foot raised (units)
  open: number; // mouth/jaw open 0..1
  smear: number; // 1 on the strike frame
};
const SK0: Sk = { bob: 0, lean: 0, tilt: 0, aF: [0.2, -0.3], aB: [-0.1, -0.3], lF: 0.06, lB: -0.06, lift: 0, open: 0, smear: 0 };
const sk = (o: Partial<Sk>): Sk => ({ ...SK0, ...o });

/** Generic keyframes, shared by the humanoids; kinds exaggerate on top. */
function pose(o: Pose): Sk {
  const f = o.f;
  switch (o.anim) {
    case 'idle': {
      const b = [0, 0.012, 0.024, 0.012][f % 4];
      return sk({ bob: b, aF: [0.25 + b, -0.35], aB: [-0.05 - b, -0.3], tilt: b * 2 });
    }
    case 'walk': {
      const ph = (f / 8) * tau;
      return sk({
        bob: -Math.abs(cos(ph)) * 0.035 + 0.02,
        lean: 0.1,
        aF: [-sin(ph) * 0.55 + 0.1, -0.35],
        aB: [sin(ph) * 0.55 - 0.05, -0.35],
        lF: sin(ph) * 0.11,
        lB: -sin(ph) * 0.11,
        lift: Math.max(0, cos(ph)) * 0.05,
      });
    }
    case 'attack':
      return [
        sk({ lean: -0.12, aF: [-1.4, -0.7], aB: [-1.1, -0.6], bob: 0.02, lF: 0.08, lB: -0.1 }),
        sk({ lean: -0.24, aF: [-2.3, -0.5], aB: [-2.0, -0.4], bob: 0.04, lF: 0.1, lB: -0.12, tilt: -0.15 }),
        sk({ lean: -0.32, aF: [-2.75, -0.25], aB: [-2.5, -0.25], bob: 0.06, lF: 0.12, lB: -0.14, tilt: -0.2, open: 1 }),
        sk({ lean: 0.38, aF: [1.5, 0.05], aB: [1.25, 0.1], bob: 0.05, lF: 0.2, lB: -0.14, open: 1, smear: 1 }),
        sk({ lean: 0.32, aF: [1.25, 0.15], aB: [1.05, 0.25], bob: 0.04, lF: 0.2, lB: -0.14, open: 1 }),
        sk({ lean: 0.12, aF: [0.6, -0.3], aB: [0.35, -0.3], bob: 0.02, lF: 0.12, lB: -0.1 }),
      ][Math.min(5, f)];
    case 'flinch':
      return f === 0
        ? sk({ lean: -0.45, tilt: -0.45, aF: [1.1, -0.9], aB: [1.5, -0.6], bob: 0.03, lF: 0.12, lB: -0.04, open: 1 })
        : sk({ lean: -0.22, tilt: -0.2, aF: [0.7, -0.6], aB: [0.9, -0.5], bob: 0.02, lF: 0.1, lB: -0.06, open: 0.5 });
    case 'launched': {
      const j = [0, 0.7, 1.4, 0.7][f % 4];
      return sk({
        lean: -0.3 + j * 0.2,
        tilt: -0.4,
        aF: [2.3 + j, -0.6 + j * 0.3],
        aB: [-1.9 - j * 0.6, -0.3],
        lF: 0.16 - j * 0.08,
        lB: -0.16 + j * 0.05,
        lift: 0.1 + j * 0.05,
        open: 1,
      });
    }
    case 'dead':
      return sk({ lean: -0.3, tilt: -0.55, aF: [1.9, -0.4], aB: [-1.2, -0.5], lF: 0.14, lB: -0.1, open: 1 });
  }
}

type V = [number, number];
const rot = (x: number, y: number, a: number): V => [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
/** Joint chain: shoulder → elbow → hand for angles measured from straight down (+ forward). */
function chain(s: V, a1: number, a2: number, l1: number, l2: number): [V, V] {
  const e: V = [s[0] + sin(a1) * l1, s[1] + cos(a1) * l1];
  const h: V = [e[0] + sin(a1 + a2) * l2, e[1] + cos(a1 + a2) * l2];
  return [e, h];
}
/** Body frame: hip and neck points from height, bob and lean. */
function body(hipY: number, neck: number, k: Sk): { hip: V; nk: V; up: (x: number, y: number) => V } {
  const hip: V = [0, -hipY + k.bob];
  const up = (x: number, y: number) => add(hip, rot(x, y, k.lean));
  return { hip, nk: up(0, -neck), up };
}

// ---------- the puppet monk ----------
function monk(p: Pix, o: Pose) {
  const k = pose(o);
  const { hip, nk, up } = body(0.42, 0.3, k);
  const lean = k.lean;
  // feet (black slippers)
  p.next().oval(M.ink, k.lB, -0.03 - (k.lift ? 0 : 0), 0.07, 0.035);
  p.next().oval(M.ink, k.lF, -0.03 - k.lift, 0.07, 0.035);
  // back arm (behind the robe)
  const sB: V = up(-0.06, -0.27);
  const [eB, hB] = chain(sB, k.aB[0] - lean, k.aB[1], 0.19, 0.17);
  p.next().limb(M.cream, sB[0], sB[1], eB[0], eB[1], 0.05, 0.055).limb(M.cream, eB[0], eB[1], hB[0], hB[1], 0.055, 0.07);
  p.next().oval(M.porc, hB[0], hB[1] + 0.02, 0.04, 0.045);
  // robe: cream bell with a violet front panel and gold trim; the hem swings opposite the lean
  const sway = -lean * 0.06 + (k.lF - k.lB) * 0.15;
  const sh0 = up(-0.15, -0.3),
    sh1 = up(0.13, -0.3);
  const w0 = up(-0.17, 0),
    w1 = up(0.15, 0);
  const hem0: V = [-0.25 + sway, -0.05],
    hem1: V = [0.22 + sway, -0.05];
  p.next({ grain: 0.06 }).poly(M.cream, sh0[0], sh0[1], sh1[0], sh1[1], w1[0], w1[1], hem1[0], hem1[1], hem1[0] - 0.08, -0.02, hem0[0] + 0.1, -0.02, hem0[0], hem0[1], w0[0], w0[1]);
  // folds
  p.line(M.cream, 1, w0[0] + 0.08, w0[1], hem0[0] + 0.12, -0.06).line(M.cream, 1, w1[0] - 0.05, w1[1] + 0.05, hem1[0] - 0.1, -0.06);
  // violet tabard
  const t0 = up(0.0, -0.28),
    t1 = up(0.1, -0.28);
  p.next().poly(M.robe, t0[0], t0[1], t1[0], t1[1], 0.13 + sway, -0.08, -0.01 + sway, -0.08);
  p.lines(M.gold, 3, t0[0], t0[1], -0.01 + sway, -0.08).lines(M.gold, 3, t1[0], t1[1], 0.13 + sway, -0.08);
  p.line(M.gold, 2, hem0[0] + 0.02, -0.06, hem1[0] - 0.02, -0.06);
  // rope belt + rosary
  const b0 = up(-0.17, -0.02),
    b1 = up(0.16, -0.02);
  p.next().limb(M.rope, b0[0], b0[1], b1[0], b1[1], 0.022);
  for (let i = 0; i < 5; i++) p.dot(M.gold, 3, b1[0] - 0.03 + i * 0.006, b1[1] + 0.03 + i * 0.03);
  p.dot(M.gold, 4, b1[0] - 0.01, b1[1] + 0.19);
  // cowl
  const hd = add(nk, rot(0, -0.14, lean + k.tilt));
  p.next().oval(M.hood, hd[0] - 0.05, hd[1] - 0.005, 0.17, 0.19, lean + k.tilt);
  // porcelain mask: big, cracked, weeping
  const a = lean + k.tilt;
  p.next({ lift: 0.1 }).oval(M.porc, hd[0] + 0.035, hd[1] + 0.01, 0.125, 0.155, a);
  const m = (x: number, y: number) => add(hd, rot(x, y, a));
  const eye0 = m(0.0, -0.01),
    eye1 = m(0.09, -0.01);
  p.line(M.ink, 1, eye0[0] - 0.035, eye0[1], eye0[0] + 0.02, eye0[1] + 0.012).line(M.ink, 1, eye0[0] - 0.03, eye0[1] + 0.012, eye0[0] + 0.02, eye0[1] + 0.02);
  p.line(M.ink, 1, eye1[0] - 0.02, eye1[1] + 0.012, eye1[0] + 0.03, eye1[1]).line(M.ink, 1, eye1[0] - 0.02, eye1[1] + 0.02, eye1[0] + 0.025, eye1[1] + 0.012);
  p.line(M.blood, 3, eye0[0], eye0[1] + 0.035, eye0[0] - 0.01, eye0[1] + 0.1).line(M.blood, 2, eye1[0], eye1[1] + 0.035, eye1[0] + 0.005, eye1[1] + 0.12);
  const mo = m(0.05, 0.085);
  if (k.open > 0.6) p.oval(M.ink, mo[0], mo[1], 0.03, 0.03).dot(M.porc, 4, mo[0] - 0.01, mo[1] - 0.02);
  else p.line(M.ink, 1, mo[0] - 0.03, mo[1] + 0.01, mo[0], mo[1]).line(M.ink, 1, mo[0], mo[1], mo[0] + 0.03, mo[1] + 0.01);
  if (o.anim === 'flinch' || o.anim === 'dead' || o.anim === 'launched') {
    const c0 = m(-0.06, -0.12);
    p.lines(M.ink, 1, c0[0], c0[1], c0[0] + 0.04, c0[1] + 0.05, c0[0] + 0.02, c0[1] + 0.09, c0[0] + 0.06, c0[1] + 0.14);
  }
  const shine = m(0.08, -0.1);
  p.dot(M.porc, 4, shine[0], shine[1]).dot(M.porc, 4, shine[0] + 0.03, shine[1] + 0.01);
  // front arm
  const sF: V = up(0.07, -0.27);
  const [eF, hF] = chain(sF, k.aF[0] - lean, k.aF[1], 0.19, 0.17);
  p.next().limb(M.cream, sF[0], sF[1], eF[0], eF[1], 0.055, 0.06).limb(M.cream, eF[0], eF[1], hF[0], hF[1], 0.06, 0.075);
  p.line(M.gold, 3, eF[0] + (hF[0] - eF[0]) * 0.8 - 0.04, eF[1] + (hF[1] - eF[1]) * 0.8, eF[0] + (hF[0] - eF[0]) * 0.8 + 0.04, eF[1] + (hF[1] - eF[1]) * 0.8);
  p.next().oval(M.porc, hF[0], hF[1] + 0.02, 0.045, 0.05);
  p.dot(M.ink, 1, hF[0], hF[1] + 0.01); // puppet joint pin
  // puppet strings rise off the top of the sprite
  if (o.anim !== 'launched' && o.anim !== 'dead') {
    p.next({ rim: false, outline: false }).line(M.cream, 1, hF[0], hF[1], hF[0] + 0.05, -1.4, false).line(M.cream, 1, hd[0], hd[1] - 0.18, hd[0], -1.4, false);
  }
  if (k.smear) smear(p, M.cream, hip[0] + 0.1, -0.7, 0.5, -1.9, -0.2);
  void hB;
}

/** A pale swing arc inside the sprite on the strike frame (centre, radius, from/to angle). */
function smear(p: Pix, m: number, cx: number, cy: number, r: number, a0: number, a1: number) {
  p.next({ shade: 'glow', rim: false, outline: false });
  const n = 10;
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push(cx + cos(a) * r, cy + sin(a) * r);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / n;
    const rr = r * (1 - 0.18 * Math.sin((i / n) * Math.PI));
    pts.push(cx + cos(a) * rr, cy + sin(a) * rr);
  }
  p.poly(m, ...pts);
}

// ---------- censer acolyte ----------
function acolyte(p: Pix, o: Pose) {
  const k = pose(o);
  const { nk, up } = body(0.44, 0.32, k);
  const lean = k.lean;
  // censer swing angle: pendulum at idle/walk, overhead arc on attack
  const swing =
    o.anim === 'attack'
      ? [-0.6, -1.8, -2.7, 1.6, 1.3, 0.5][Math.min(5, o.f)]
      : o.anim === 'walk'
        ? sin((o.f / 8) * tau) * 0.5
        : o.anim === 'idle'
          ? sin((o.f / 4) * tau) * 0.25
          : 1.8;
  // smoke trail puffs (drawn first: behind)
  const sF: V = up(0.06, -0.28);
  const handA = o.anim === 'attack' ? k.aF[0] : 0.5;
  const [eF, hF] = chain(sF, handA - lean, -0.6, 0.18, 0.15);
  const cL = 0.3;
  const cz: V = [hF[0] + sin(swing) * cL, hF[1] + cos(swing) * cL];
  for (let i = 0; i < 3; i++) {
    const s = i + 1;
    p.next({ shade: 'flat', rim: false }).oval(M.lilac, cz[0] - s * 0.07 - 0.02 * ((o.f + i) % 2), cz[1] - s * 0.09, 0.05 + s * 0.012, 0.045 + s * 0.01);
  }
  p.next().oval(M.ink, k.lB, -0.03, 0.07, 0.035);
  p.next().oval(M.ink, k.lF, -0.03 - k.lift, 0.07, 0.035);
  // back arm
  const sB = up(-0.07, -0.28);
  const [eB, hB] = chain(sB, k.aB[0] - lean, k.aB[1], 0.18, 0.16);
  p.next().limb(M.robe, sB[0], sB[1], eB[0], eB[1], 0.05).limb(M.robe, eB[0], eB[1], hB[0], hB[1], 0.05, 0.075);
  // robe: violet over cream inner, long trailing hem
  const sway = -lean * 0.08 + (k.lF - k.lB) * 0.2;
  const s0 = up(-0.15, -0.31),
    s1 = up(0.12, -0.31),
    w0 = up(-0.18, 0),
    w1 = up(0.14, 0);
  p.next({ grain: 0.05 }).poly(M.robe, s0[0], s0[1], s1[0], s1[1], w1[0], w1[1], 0.24 + sway, -0.02, 0.1 + sway, 0, -0.12 + sway, 0.0, -0.3 + sway, -0.02, w0[0], w0[1]);
  p.next().poly(M.cream, ...up(0.02, -0.28), ...up(0.1, -0.28), 0.17 + sway, -0.03, 0.02 + sway, -0.03);
  p.lines(M.gold, 3, ...up(0.02, -0.28), 0.02 + sway, -0.03).lines(M.gold, 3, ...up(0.1, -0.28), 0.17 + sway, -0.03);
  p.line(M.robe, 1, w0[0] + 0.05, w0[1], -0.2 + sway, -0.04).line(M.robe, 1, w0[0] + 0.13, w0[1] + 0.03, -0.08 + sway, -0.04);
  // deep hood with a skull-pale mask inside
  const a = lean + k.tilt;
  const hd = add(nk, rot(0, -0.14, a));
  const hm = (x: number, y: number) => add(hd, rot(x, y, a));
  p.next().poly(M.robe, ...hm(-0.2, 0.12), ...hm(-0.14, -0.12), ...hm(-0.02, -0.22), ...hm(0.12, -0.14), ...hm(0.16, 0.04), ...hm(0.12, 0.16), ...hm(-0.1, 0.18));
  p.next().oval(M.ink, ...hm(0.06, 0.01), 0.1, 0.13, a);
  p.next({ lift: 0.05 }).oval(M.bone, ...hm(0.08, 0.02), 0.07, 0.1, a);
  const e = hm(0.08, 0.0);
  p.dot(M.ink, 1, e[0] - 0.035, e[1]).dot(M.ink, 1, e[0] - 0.02, e[1]).dot(M.ink, 1, e[0] + 0.025, e[1]).dot(M.ink, 1, e[0] + 0.04, e[1]);
  p.line(M.ink, 1, ...hm(0.06, 0.07), ...hm(0.1, 0.07));
  // front arm holding the chain
  p.next().limb(M.robe, sF[0], sF[1], eF[0], eF[1], 0.05).limb(M.robe, eF[0], eF[1], hF[0], hF[1], 0.05, 0.075);
  p.next().oval(M.bone, hF[0], hF[1] + 0.01, 0.035, 0.035);
  // chain + censer (gold lantern with a red ember window)
  p.next({ rim: false });
  for (let i = 1; i < 7; i++) p.dot(M.gold, i % 2 ? 2 : 3, hF[0] + ((cz[0] - hF[0]) * i) / 7, hF[1] + ((cz[1] - hF[1]) * i) / 7);
  p.next().oval(M.gold, cz[0], cz[1] + 0.04, 0.06, 0.07);
  p.poly(M.gold, cz[0] - 0.03, cz[1] - 0.02, cz[0] + 0.03, cz[1] - 0.02, cz[0], cz[1] - 0.07);
  p.next({ shade: 'glow' }).rect(M.fire, cz[0] - 0.02, cz[1] + 0.02, 0.04, 0.035);
  if (k.smear) smear(p, M.lilac, hF[0], hF[1], cL, -2.6, 1.6);
  void hB;
}

// ---------- shield-line templar ----------
function templar(p: Pix, o: Pose) {
  const k = pose(o);
  const { hip, nk, up } = body(0.5, 0.36, k);
  const lean = k.lean;
  // legs: gold greaves
  const leg = (fx: number, lift: number, m: number) => {
    const knee: V = [(hip[0] + fx) / 2 + 0.05, (hip[1] - lift) / 2 + 0.02];
    p.next({ grain: 0.08 }).limb(m, hip[0] + fx * 0.3, hip[1], knee[0], knee[1], 0.075, 0.07).limb(m, knee[0], knee[1], fx, -0.07 - lift, 0.07, 0.06);
    p.oval(m, knee[0] + 0.02, knee[1], 0.06, 0.055);
    p.next().poly(M.iron, fx - 0.08, -lift, fx + 0.12, -lift, fx + 0.1, -0.07 - lift, fx - 0.06, -0.08 - lift);
  };
  leg(k.lB, 0, M.bronze);
  // back arm + sword (raised on the wind-up)
  const sB = up(-0.1, -0.3);
  const atk = o.anim === 'attack';
  const [eB, hB] = chain(sB, (atk ? k.aF[0] : k.aB[0] + 0.5) - lean, k.aB[1], 0.18, 0.16);
  const swA = atk ? k.aF[0] + 2.8 : o.anim === 'flinch' || o.anim === 'launched' ? 2.2 : 0.4;
  const tip: V = [hB[0] + sin(swA) * 0.62, hB[1] - cos(swA) * 0.62];
  p.next().limb(M.steel, hB[0], hB[1], tip[0], tip[1], 0.03, 0.015);
  p.line(M.steel, 4, hB[0] + (tip[0] - hB[0]) * 0.2, hB[1] + (tip[1] - hB[1]) * 0.2, tip[0], tip[1]);
  p.next().limb(M.gold, hB[0] - cos(swA) * 0.07, hB[1] - sin(swA) * 0.07, hB[0] + cos(swA) * 0.07, hB[1] + sin(swA) * 0.07, 0.02);
  p.next({ grain: 0.08 }).limb(M.bronze, sB[0], sB[1], eB[0], eB[1], 0.06).limb(M.bronze, eB[0], eB[1], hB[0], hB[1], 0.06, 0.055);
  // torso: cuirass + red tabard
  const s0 = up(-0.17, -0.34),
    s1 = up(0.15, -0.34),
    w0 = up(-0.15, 0),
    w1 = up(0.14, 0);
  p.next({ grain: 0.1 }).poly(M.gold, s0[0], s0[1], s1[0], s1[1], ...up(0.17, -0.2), w1[0], w1[1], w0[0], w0[1], ...up(-0.18, -0.2));
  p.line(M.gold, 1, ...up(0.0, -0.33), ...up(0.01, -0.02)).line(M.gold, 1, ...up(-0.15, -0.12), ...up(0.15, -0.12));
  for (const [rx, ry] of [[-0.12, -0.28], [0.1, -0.28], [-0.12, -0.05], [0.1, -0.05]] as const) p.dot(M.gold, 4, ...up(rx, ry));
  const sway = (k.lF - k.lB) * 0.2 - lean * 0.08;
  p.next({ grain: 0.05 }).poly(M.red, ...up(-0.09, -0.02), ...up(0.09, -0.02), 0.11 + sway, -0.14, 0.04 + sway, -0.11, -0.03 + sway, -0.15, -0.1 + sway, -0.13);
  p.next().limb(M.iron, ...up(-0.16, 0.0), ...up(0.15, 0.0), 0.03);
  p.dot(M.gold, 4, ...up(0.02, 0.0));
  leg(k.lF, k.lift, M.gold);
  // pauldrons
  p.next({ grain: 0.08 }).oval(M.gold, ...up(-0.12, -0.33), 0.1, 0.075, lean - 0.3);
  p.line(M.gold, 1, ...up(-0.2, -0.31), ...up(-0.05, -0.36));
  // great helm with cross visor
  const a = lean + k.tilt;
  const hd = add(nk, rot(0, -0.13, a));
  const hm = (x: number, y: number) => add(hd, rot(x, y, a));
  p.next({ grain: 0.1 }).poly(M.gold, ...hm(-0.12, 0.12), ...hm(-0.13, -0.06), ...hm(-0.06, -0.15), ...hm(0.06, -0.15), ...hm(0.13, -0.07), ...hm(0.14, 0.12));
  p.line(M.gold, 4, ...hm(-0.05, -0.13), ...hm(0.05, -0.13));
  p.rect(M.ink, ...hm(0.0, -0.035), 0.13, 0.03);
  p.rect(M.ink, ...hm(0.06, -0.035), 0.025, 0.12);
  p.dot(M.eye, 3, ...hm(0.1, -0.025));
  p.line(M.gold, 1, ...hm(-0.12, 0.08), ...hm(0.14, 0.08));
  for (let i = 0; i < 3; i++) p.dot(M.ink, 1, ...hm(0.04 + i * 0.03, 0.05));
  // plume of red horsehair (back)
  p.next().limb(M.red, ...hm(-0.02, -0.15), ...hm(-0.2, -0.05), 0.035, 0.02);
  // front arm + kite shield (only while armoured; else a bare gauntlet)
  const sF = up(0.08, -0.3);
  const [eF, hF] = chain(sF, (atk ? 0.6 + k.aB[0] * 0.2 : k.aF[0] * 0.3 + 0.5) - lean, -0.9, 0.17, 0.14);
  p.next({ grain: 0.08 }).limb(M.gold, sF[0], sF[1], eF[0], eF[1], 0.06).limb(M.gold, eF[0], eF[1], hF[0], hF[1], 0.06, 0.055);
  if (o.armor) {
    const c: V = [hF[0] + 0.07, hF[1] + 0.02];
    const sa = lean * 0.6 + (o.anim === 'attack' && o.f >= 3 ? 0.25 : 0);
    const sh = (x: number, y: number) => add(c, rot(x, y, sa));
    p.next({ grain: 0.12, lift: 0.05 }).poly(M.gold, ...sh(-0.16, -0.26), ...sh(0.16, -0.26), ...sh(0.17, -0.02), ...sh(0.08, 0.2), ...sh(0.0, 0.32), ...sh(-0.08, 0.2), ...sh(-0.17, -0.02));
    p.lines(M.gold, 4, ...sh(-0.13, -0.24), ...sh(0.13, -0.24));
    p.next({ shade: 'flat' }).poly(M.red, ...sh(-0.025, -0.21), ...sh(0.025, -0.21), ...sh(0.025, 0.2), ...sh(-0.025, 0.2));
    p.poly(M.red, ...sh(-0.12, -0.08), ...sh(0.12, -0.08), ...sh(0.12, -0.03), ...sh(-0.12, -0.03));
    p.lines(M.gold, 1, ...sh(0.1, -0.2), ...sh(0.04, -0.12), ...sh(0.08, -0.05)); // dents
    p.dot(M.gold, 4, ...sh(-0.12, -0.2)).dot(M.gold, 4, ...sh(0.12, -0.2)).dot(M.gold, 4, ...sh(0.0, 0.25));
  }
  if (k.smear) smear(p, M.steel, sB[0], sB[1], 0.75, -2.2, 0.9);
}

// ---------- iron hound ----------
function hound(p: Pix, o: Pose) {
  // quadruped: body pitch, four legs, head + jaw; lope is a 4-beat gallop
  let pitch = 0,
    bodyY = -0.42,
    bodyX = 0,
    jaw = 0.15,
    headA = 0.1,
    spread = 0;
  const legs: [number, number, number, number] = [0, 0, 0, 0]; // per-leg phase offset in x
  const lifts: [number, number, number, number] = [0, 0, 0, 0];
  const f = o.f;
  if (o.anim === 'walk') {
    const ph = (f / 8) * tau;
    pitch = sin(ph) * 0.12;
    bodyY = -0.42 - Math.abs(sin(ph)) * 0.05;
    const leg = (off: number, i: number) => {
      legs[i] = sin(ph + off) * 0.16;
      lifts[i] = Math.max(0, cos(ph + off)) * 0.08;
    };
    leg(0, 0);
    leg(0.6, 1);
    leg(Math.PI, 2);
    leg(Math.PI + 0.6, 3);
    jaw = 0.25 + Math.max(0, sin(ph)) * 0.15;
  } else if (o.anim === 'idle') {
    bodyY = -0.42 + [0, 0.01, 0.02, 0.01][f % 4];
    jaw = 0.1 + [0, 0.05, 0.1, 0.05][f % 4];
    headA = 0.15;
  } else if (o.anim === 'attack') {
    const T = [
      [0.18, -0.36, -0.05, 0.4, 0.0],
      [0.28, -0.32, -0.1, 0.55, 0.0],
      [0.34, -0.3, -0.14, 0.7, 0.0],
      [-0.12, -0.52, 0.2, 1.0, 0.25],
      [-0.05, -0.46, 0.22, 0.6, 0.2],
      [0.05, -0.42, 0.08, 0.3, 0.05],
    ][Math.min(5, f)];
    [pitch, bodyY, bodyX, jaw, spread] = T;
    headA = f < 3 ? 0.35 : -0.15;
    legs[0] = legs[1] = spread + (f < 3 ? 0.05 : 0.12);
    legs[2] = legs[3] = -spread - (f < 3 ? 0.05 : 0.08);
    if (f === 3) lifts[0] = lifts[1] = 0.12;
  } else if (o.anim === 'flinch') {
    pitch = f === 0 ? -0.35 : -0.18;
    headA = f === 0 ? -0.7 : -0.35;
    jaw = 0.8;
    bodyX = -0.04;
  } else {
    // launched / dead: legs splayed, head thrown back
    const j = o.anim === 'dead' ? 0.5 : [0, 0.6, 1.2, 0.6][f % 4];
    pitch = -0.4 + j * 0.3;
    headA = -0.8;
    jaw = 1;
    legs[0] = 0.2 + j * 0.1;
    legs[1] = 0.1;
    legs[2] = -0.25;
    legs[3] = -0.15 - j * 0.1;
    lifts[0] = lifts[1] = lifts[2] = lifts[3] = 0.15;
  }
  const b = (x: number, y: number): V => add([bodyX, bodyY], rot(x, y, -pitch));
  const sh = b(0.24, -0.02),
    hp = b(-0.26, -0.02);
  const legDraw = (root: V, dx: number, lift: number, front: boolean, m: number) => {
    const foot: V = [root[0] + dx, -0.02 - lift];
    const knee: V = front ? [(root[0] + foot[0]) / 2 - 0.05, (root[1] + foot[1]) / 2] : [(root[0] + foot[0]) / 2 + 0.07, (root[1] + foot[1]) / 2 - 0.02];
    p.next({ grain: 0.1 }).limb(m, root[0], root[1], knee[0], knee[1], front ? 0.07 : 0.09, 0.05).limb(m, knee[0], knee[1], foot[0], foot[1], 0.045, 0.04);
    p.dot(M.gold, 3, knee[0], knee[1]);
    p.next().poly(m, foot[0] - 0.05, foot[1] + 0.02, foot[0] + 0.08, foot[1] + 0.02, foot[0] + 0.06, foot[1] - 0.03, foot[0] - 0.04, foot[1] - 0.04);
    for (let i = 0; i < 3; i++) p.dot(M.bone, 3, foot[0] + 0.07 + i * 0.012, foot[1] + 0.02 - i * 0.008);
  };
  // far legs
  legDraw(b(0.2, 0.06), legs[1], lifts[1], true, M.iron);
  legDraw(b(-0.24, 0.06), legs[3], lifts[3], false, M.iron);
  // tail: segmented iron whip
  const t0 = b(-0.36, -0.06);
  p.next().limb(M.iron, t0[0], t0[1], t0[0] - 0.16, t0[1] - 0.1 - pitch * 0.2, 0.035, 0.018);
  // body: barrel chest, tuck waist, plated
  p.next({ grain: 0.12 }).poly(M.iron, ...b(-0.38, -0.05), ...b(-0.3, -0.16), ...b(-0.05, -0.15), ...b(0.18, -0.2), ...b(0.33, -0.14), ...b(0.36, 0.02), ...b(0.27, 0.14), ...b(0.1, 0.1), ...b(-0.12, 0.08), ...b(-0.3, 0.1), ...b(-0.4, 0.04));
  // plate seams + rivets
  for (const x of [-0.2, -0.05, 0.1, 0.24]) p.line(M.iron, 1, ...b(x, -0.14), ...b(x - 0.03, 0.08));
  for (const x of [-0.27, -0.12, 0.03, 0.17]) p.dot(M.gold, 3, ...b(x, -0.1));
  // ribs exposed (cage of springs) under the belly
  p.next().limb(M.gold, ...b(-0.08, 0.07), ...b(0.12, 0.09), 0.018);
  for (let i = 0; i < 4; i++) p.dot(M.gold, 4, ...b(-0.06 + i * 0.05, 0.08));
  // back spikes, gold-tipped
  for (let i = 0; i < 6; i++) {
    const x = -0.32 + i * 0.11;
    const r = b(x, -0.14 - (i === 3 ? 0.04 : 0));
    const tip = b(x - 0.05, -0.29 - (i % 2) * 0.04);
    p.next().poly(M.iron, r[0] - 0.04, r[1], r[0] + 0.04, r[1], tip[0], tip[1]);
    p.dot(M.gold, 4, tip[0], tip[1] + 0.01);
  }
  // near legs
  legDraw(hp, legs[2], lifts[2], false, M.iron);
  legDraw(sh, legs[0], lifts[0], true, M.iron);
  // head: wolf skull of riveted iron, gold fangs, ember eye
  const neck = b(0.3, -0.1);
  const ha = -pitch + headA;
  const h = (x: number, y: number) => add(neck, rot(x, y, ha));
  p.next({ grain: 0.1 }).poly(M.iron, ...h(-0.06, -0.1), ...h(0.06, -0.15), ...h(0.18, -0.12), ...h(0.33, -0.06), ...h(0.35, 0.0), ...h(0.2, 0.03), ...h(0.04, 0.08), ...h(-0.06, 0.06));
  // ears
  p.next().poly(M.iron, ...h(0.0, -0.11), ...h(0.06, -0.14), ...h(-0.02, -0.28));
  p.dot(M.gold, 4, ...h(-0.015, -0.24));
  // lower jaw hinged at the back
  const ja = jaw * 0.55;
  const jw = (x: number, y: number) => add(h(0.08, 0.02), rot(x, y, ja));
  p.next({ grain: 0.1 }).poly(M.iron, ...jw(-0.04, -0.02), ...jw(0.24, -0.01), ...jw(0.22, 0.04), ...jw(0.0, 0.06));
  // mouth interior + teeth
  if (jaw > 0.2) p.next({ shade: 'flat' }).poly(M.blood, ...h(0.1, 0.02), ...h(0.3, 0.01), ...jw(0.2, -0.01), ...jw(0.02, -0.01));
  for (let i = 0; i < 4; i++) {
    p.dot(M.gold, 4, ...h(0.14 + i * 0.045, 0.025)).dot(M.gold, 3, ...h(0.14 + i * 0.045, 0.04));
    p.dot(M.gold, 4, ...jw(0.06 + i * 0.045, -0.02));
  }
  p.next({ shade: 'glow', rim: false }).oval(M.eye, ...h(0.13, -0.075), 0.03, 0.02, ha);
  p.line(M.iron, 1, ...h(0.06, -0.1), ...h(0.2, -0.1)); // brow plate
  p.dot(M.ink, 0, ...h(0.33, -0.04)); // nostril
  // collar with gold studs
  const c0 = b(0.26, -0.16),
    c1 = b(0.28, 0.06);
  p.next().limb(M.bronze, c0[0], c0[1], c1[0], c1[1], 0.035);
  p.dot(M.gold, 4, (c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2);
}

// ---------- stained-glass saint ----------
const PANES = [M.glassC, M.glassR, M.glassA, M.glassV, M.glassG, M.glassC];
function saint(p: Pix, o: Pose) {
  const k = pose(o);
  // floats: hover bob, no legs; the robe tapers to a point
  const hov = o.anim === 'walk' ? sin((o.f / 8) * tau) * 0.03 : o.anim === 'idle' ? [0, 0.015, 0.03, 0.015][o.f % 4] : 0;
  const { nk, up } = body(0.62, 0.42, { ...k, bob: k.bob + hov - 0.02 });
  const lean = k.lean;
  // halo (cyan glow ring)
  const a = lean + k.tilt;
  const hd = add(nk, rot(0, -0.13, a));
  p.next({ shade: 'glow', rim: false }).oval(M.cyan, hd[0] - 0.03, hd[1] - 0.02, 0.2, 0.2);
  p.cut(...circle(hd[0] - 0.03, hd[1] - 0.02, 0.165, 14));
  // back arm (glass sleeve)
  const sB = up(-0.1, -0.38);
  const [eB, hB] = chain(sB, k.aB[0] - lean, k.aB[1], 0.2, 0.18);
  p.next().limb(M.glassV, sB[0], sB[1], eB[0], eB[1], 0.06).limb(M.glassV, eB[0], eB[1], hB[0], hB[1], 0.06, 0.07);
  p.stain([M.glassV, M.glassR], 0.08, o.id + 3);
  // robe of panes in a lead frame
  const sw = -lean * 0.1 + hov;
  const s0 = up(-0.17, -0.4),
    s1 = up(0.14, -0.4);
  p.next({ lift: 0.12 }).poly(M.glassC, s0[0], s0[1], s1[0], s1[1], ...up(0.2, -0.05), 0.24 + sw, -0.18, 0.12 + sw, -0.02, -0.02 + sw, 0.0, -0.2 + sw, -0.06, -0.3 + sw, -0.16, ...up(-0.22, -0.05));
  p.stain(PANES, 0.09, o.id);
  p.lines(M.lead, 1, s0[0], s0[1], -0.3 + sw, -0.16).lines(M.lead, 1, ...up(0.0, -0.4), -0.02 + sw, 0.0);
  // front arm raised to bless/curse; the hand glows cyan on the wind-up
  const sF = up(0.08, -0.38);
  const [eF, hF] = chain(sF, k.aF[0] - lean, k.aF[1], 0.2, 0.18);
  // pale face, long hair of lead
  p.next().poly(M.lead, ...add(hd, rot(-0.13, -0.1, a)), ...add(hd, rot(0.05, -0.14, a)), ...add(hd, rot(0.02, 0.2, a)), ...add(hd, rot(-0.16, 0.26, a)));
  p.next({ lift: 0.1 }).oval(M.porc, hd[0] + 0.03, hd[1] + 0.01, 0.085, 0.12, a);
  const hm = (x: number, y: number) => add(hd, rot(x, y, a));
  p.line(M.lead, 1, ...hm(0.02, -0.01), ...hm(0.06, -0.01)).line(M.lead, 1, ...hm(0.08, -0.01), ...hm(0.1, -0.01));
  p.line(M.porc, 1, ...hm(0.075, 0.0), ...hm(0.09, 0.05));
  p.line(M.lead, 1, ...hm(0.04, 0.07), ...hm(0.08, 0.07));
  if (k.open > 0.6) p.oval(M.ink, ...hm(0.06, 0.07), 0.02, 0.025);
  p.next().limb(M.glassA, sF[0], sF[1], eF[0], eF[1], 0.06).limb(M.glassA, eF[0], eF[1], hF[0], hF[1], 0.06, 0.07);
  p.stain([M.glassA, M.glassG], 0.08, o.id + 5);
  p.next({ lift: 0.1 }).oval(M.porc, hF[0], hF[1] + 0.02, 0.04, 0.045);
  if (o.anim === 'attack' && o.f <= 4) {
    const g = o.f === 3 || o.f === 4 ? 0.12 : 0.05 + o.f * 0.025;
    p.next({ shade: 'glow', rim: false, outline: false }).oval(M.cyan, hF[0], hF[1], g, g);
  }
  if (k.smear) {
    p.next({ shade: 'glow', rim: false, outline: false }).limb(M.cyan, hF[0], hF[1], hF[0] + 0.5, hF[1] - 0.05, 0.05, 0.02);
  }
  void hB;
}
const circle = (cx: number, cy: number, r: number, n: number) => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + cos((i / n) * tau) * r, cy + sin((i / n) * tau) * r);
  return out;
};

// ---------- bell-ringer brute ----------
function brute(p: Pix, o: Pose) {
  const k0 = pose(o);
  const k = { ...k0, lF: k0.lF * 1.4, lB: k0.lB * 1.4, bob: k0.bob * 1.6 };
  const { hip, nk, up } = body(0.62, 0.55, k);
  const lean = k.lean * 0.8;
  const atk = o.anim === 'attack';
  // legs: thick furred thighs, iron shin guards
  const leg = (fx: number, lift: number) => {
    const knee: V = [(hip[0] + fx) / 2 + 0.07, (hip[1] - lift) / 2];
    p.next({ grain: 0.15 }).limb(M.fur, hip[0] + fx * 0.3, hip[1], knee[0], knee[1], 0.13, 0.11).limb(M.fur, knee[0], knee[1], fx, -0.08 - lift, 0.1, 0.08);
    p.next({ grain: 0.1 }).limb(M.iron, knee[0] + 0.01, knee[1] + 0.06, fx + 0.01, -0.12 - lift, 0.085, 0.07);
    p.dot(M.gold, 4, knee[0] + 0.03, knee[1] + 0.1);
    p.next().poly(M.hide, fx - 0.1, -lift, fx + 0.16, -lift, fx + 0.12, -0.08 - lift, fx - 0.08, -0.08 - lift);
    for (let i = 0; i < 3; i++) p.dot(M.bone, 4, fx + 0.14 - i * 0.04, -0.005 - lift);
  };
  leg(k.lB, 0);
  // back arm: chain to the bell
  const sB = up(-0.2, -0.48);
  const [eB, hB] = chain(sB, (atk ? k.aF[0] * 0.9 : k.aB[0]) - lean, k.aB[1] * 0.6, 0.26, 0.24);
  p.next({ grain: 0.15 }).limb(M.fur, sB[0], sB[1], eB[0], eB[1], 0.11, 0.09).limb(M.fur, eB[0], eB[1], hB[0], hB[1], 0.09, 0.08);
  p.next().limb(M.red, eB[0] - 0.02, eB[1] + 0.06, eB[0] + 0.06, eB[1] + 0.1, 0.06);
  p.next().oval(M.hide, hB[0], hB[1] + 0.02, 0.075, 0.07);
  // the bell swings on a chain from the back hand
  const bellA = atk ? [-0.3, -1.6, -2.6, 1.9, 1.4, 0.6][Math.min(5, o.f)] + 3.14 : o.anim === 'walk' ? sin((o.f / 8) * tau) * 0.35 + 3.14 : 3.14 + (o.anim === 'idle' ? sin((o.f / 4) * tau) * 0.1 : 0.9);
  const bl = 0.34;
  const bc: V = [hB[0] - sin(bellA) * bl, hB[1] - cos(bellA) * bl];
  p.next({ rim: false });
  for (let i = 1; i < 6; i++) p.dot(M.iron, i % 2 ? 3 : 2, hB[0] + ((bc[0] - hB[0]) * i) / 6, hB[1] + ((bc[1] - hB[1]) * i) / 6);
  const ba = -bellA + 3.14;
  const bm = (x: number, y: number) => add(bc, rot(x, y, ba));
  p.next({ grain: 0.1, lift: 0.05 }).poly(M.gold, ...bm(-0.07, 0.0), ...bm(0.07, 0.0), ...bm(0.1, 0.12), ...bm(0.16, 0.22), ...bm(-0.16, 0.22), ...bm(-0.1, 0.12));
  p.lines(M.gold, 1, ...bm(-0.14, 0.18), ...bm(0.14, 0.18));
  p.next().oval(M.bronze, ...bm(0, 0.25), 0.04, 0.035);
  // torso: barrel gut, fur, gold pauldrons, belt
  const s0 = up(-0.3, -0.5),
    s1 = up(0.24, -0.52);
  p.next({ grain: 0.18 }).poly(M.fur, s0[0], s0[1], s1[0], s1[1], ...up(0.3, -0.3), ...up(0.28, -0.08), ...up(0.18, 0.04), ...up(-0.2, 0.04), ...up(-0.3, -0.12), ...up(-0.34, -0.36));
  p.next({ lift: 0.08 }).oval(M.hide, ...up(0.08, -0.16), 0.2, 0.19);
  p.line(M.hide, 1, ...up(0.06, -0.3), ...up(0.08, -0.05)).line(M.hide, 1, ...up(-0.06, -0.2), ...up(0.2, -0.2));
  p.next({ grain: 0.05 }).limb(M.bronze, ...up(-0.3, -0.02), ...up(0.26, -0.02), 0.045);
  p.next().rect(M.gold, ...up(-0.03, -0.06), 0.1, 0.08);
  p.dot(M.ink, 1, ...up(0.02, -0.02));
  // loincloth
  p.next({ grain: 0.05 }).poly(M.red, ...up(-0.06, 0.02), ...up(0.12, 0.02), 0.12 + (k.lF - k.lB) * 0.2, -0.18, 0.0, -0.15);
  leg(k.lF, k.lift);
  // head: lion-wolf face, red spiky mane
  const a = lean + k.tilt * 0.6;
  const hd = add(nk, rot(0.06, -0.1, a));
  const hm = (x: number, y: number) => add(hd, rot(x, y, a));
  const mane: number[] = [];
  for (let i = 0; i < 11; i++) {
    const t = Math.PI * 0.55 + (i / 10) * Math.PI * 1.35;
    const r = i % 2 ? 0.17 : 0.27;
    mane.push(...hm(-0.04 + cos(t) * r, -0.02 + sin(t) * r));
  }
  p.next({ grain: 0.1 }).poly(M.mane, ...mane);
  p.next({ grain: 0.12 }).oval(M.fur, ...hm(0.04, 0.0), 0.14, 0.15, a);
  p.next().poly(M.fur, ...hm(0.06, -0.02), ...hm(0.25, 0.0), ...hm(0.26, 0.07), ...hm(0.08, 0.1));
  p.next().oval(M.ink, ...hm(0.25, 0.015), 0.03, 0.022);
  p.next({ shade: 'glow', rim: false }).oval(M.eye, ...hm(0.1, -0.05), 0.028, 0.02, a);
  p.line(M.ink, 0, ...hm(0.04, -0.09), ...hm(0.15, -0.06));
  const jo = k.open * 0.08 + 0.02;
  p.next({ shade: 'flat' }).poly(M.blood, ...hm(0.07, 0.07), ...hm(0.22, 0.08), ...hm(0.2, 0.09 + jo), ...hm(0.08, 0.1 + jo));
  p.dot(M.bone, 4, ...hm(0.1, 0.075)).dot(M.bone, 4, ...hm(0.18, 0.08)).dot(M.bone, 3, ...hm(0.12, 0.1 + jo)).dot(M.bone, 3, ...hm(0.17, 0.1 + jo));
  // halo hubcap floating above
  const ha = hm(-0.02, -0.33);
  p.next({ shade: 'glow', rim: false }).oval(M.gold, ha[0], ha[1], 0.17, 0.045);
  p.cut(...ellipsePts(ha[0], ha[1], 0.12, 0.022, 14));
  // front arm + spiked pauldrons over it
  const sF = up(0.16, -0.48);
  const [eF, hF] = chain(sF, (atk ? k.aF[0] * 0.9 : k.aF[0]) - lean, k.aF[1] * 0.7, 0.26, 0.24);
  p.next({ grain: 0.15 }).limb(M.fur, sF[0], sF[1], eF[0], eF[1], 0.12, 0.1).limb(M.fur, eF[0], eF[1], hF[0], hF[1], 0.1, 0.085);
  p.next().limb(M.bronze, eF[0] + (hF[0] - eF[0]) * 0.3, eF[1] + (hF[1] - eF[1]) * 0.3, eF[0] + (hF[0] - eF[0]) * 0.7, eF[1] + (hF[1] - eF[1]) * 0.7, 0.1);
  p.dot(M.gold, 4, eF[0] + (hF[0] - eF[0]) * 0.5, eF[1] + (hF[1] - eF[1]) * 0.5);
  p.next().oval(M.hide, hF[0] + 0.02, hF[1] + 0.03, 0.08, 0.075);
  for (const [px, py, m] of [[-0.22, -0.5, 0.15], [0.16, -0.52, 0.14]] as const) {
    const c = up(px, py);
    p.next({ grain: 0.1 }).oval(M.gold, c[0], c[1], m, m * 0.72, lean - 0.2);
    p.next().poly(M.gold, c[0] - 0.03, c[1] - m * 0.5, c[0] + 0.03, c[1] - m * 0.5, c[0] - 0.02, c[1] - m * 1.3);
    p.dot(M.gold, 4, c[0] - 0.02, c[1] - m * 1.2);
  }
  if (k.smear) smear(p, M.gold, hB[0], hB[1], bl + 0.1, -2.6, 1.9);
}
const ellipsePts = (cx: number, cy: number, rx: number, ry: number, n: number) => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + cos((i / n) * tau) * rx, cy + sin((i / n) * tau) * ry);
  return out;
};

// ---------- props ----------
function masonry(p: Pix, o: Pose) {
  const tip = o.anim === 'flinch' ? -0.08 : o.anim === 'attack' ? [0, 0.02, 0.04, -0.06, -0.03, 0][o.f] : 0;
  const q = (x: number, y: number) => rot(x, y, tip);
  p.next({ grain: 0.18 }).poly(M.stone, ...q(-0.42, 0), ...q(0.42, 0), ...q(0.44, -0.62), ...q(0.3, -0.78), ...q(0.0, -0.92), ...q(-0.3, -0.78), ...q(-0.44, -0.62));
  // carved trefoil arch
  p.next({ grain: 0.08 }).poly(M.stone, ...q(-0.24, -0.12), ...q(0.24, -0.12), ...q(0.24, -0.5), ...q(0.0, -0.72), ...q(-0.24, -0.5));
  p.cut(...q(-0.16, -0.16), ...q(0.16, -0.16), ...q(0.16, -0.46), ...q(0.0, -0.62), ...q(-0.16, -0.46));
  p.next({ shade: 'flat' }).poly(M.ink, ...q(-0.16, -0.16), ...q(0.16, -0.16), ...q(0.16, -0.46), ...q(0.0, -0.62), ...q(-0.16, -0.46));
  p.next({ shade: 'glow', rim: false }).oval(M.glassR, ...q(0, -0.4), 0.06, 0.08);
  // block courses + cracks + moss
  p.line(M.stone, 1, ...q(-0.42, -0.3), ...q(-0.24, -0.3)).line(M.stone, 1, ...q(0.24, -0.3), ...q(0.43, -0.3)).line(M.stone, 1, ...q(-0.33, -0.3), ...q(-0.33, 0));
  p.lines(M.stone, 0, ...q(0.3, -0.7), ...q(0.36, -0.55), ...q(0.31, -0.45), ...q(0.38, -0.32));
  p.next({ shade: 'flat' }).poly(M.glassG, ...q(-0.44, -0.6), ...q(-0.3, -0.78), ...q(-0.22, -0.74), ...q(-0.38, -0.55));
}
function cage(p: Pix, o: Pose) {
  const rock = o.anim === 'walk' ? sin((o.f / 8) * tau) * 0.03 : 0;
  const q = (x: number, y: number) => rot(x, y - 0.1, rock);
  // wheels
  for (const x of [-0.42, 0.42]) {
    p.next({ grain: 0.1 }).oval(M.wood, x, -0.1, 0.1, 0.1);
    p.next().oval(M.iron, x, -0.1, 0.035, 0.035);
    const s = (o.f / 8) * tau;
    p.line(M.wood, 1, x + cos(s) * 0.09, -0.1 + sin(s) * 0.09, x - cos(s) * 0.09, -0.1 - sin(s) * 0.09);
  }
  // the hound inside (dark silhouette with ember eyes)
  p.next({ shade: 'flat' }).poly(M.ink, ...q(-0.4, -0.1), ...q(0.4, -0.1), ...q(0.4, -0.75), ...q(-0.4, -0.75));
  p.next({ shade: 'glow', rim: false }).oval(M.eye, ...q(0.18, -0.48), 0.03, 0.02).oval(M.eye, ...q(0.27, -0.47), 0.03, 0.02);
  for (let i = 0; i < 4; i++) p.dot(M.bone, 3, ...q(0.14 + i * 0.04, -0.36));
  // floor + roof + bars
  p.next({ grain: 0.1 }).poly(M.wood, ...q(-0.5, -0.06), ...q(0.5, -0.06), ...q(0.5, -0.14), ...q(-0.5, -0.14));
  p.next({ grain: 0.1 }).poly(M.iron, ...q(-0.52, -0.74), ...q(0.52, -0.74), ...q(0.44, -0.86), ...q(0.0, -0.94), ...q(-0.44, -0.86));
  p.dot(M.gold, 4, ...q(0, -0.92)).dot(M.gold, 4, ...q(-0.3, -0.82)).dot(M.gold, 4, ...q(0.3, -0.82));
  p.next().oval(M.gold, ...q(0, -1.0), 0.05, 0.05);
  for (let i = 0; i < 7; i++) {
    const x = -0.45 + i * 0.15;
    p.next().limb(M.iron, ...q(x, -0.14), ...q(x, -0.74), 0.022);
  }
  p.next().limb(M.bronze, ...q(-0.48, -0.42), ...q(0.48, -0.42), 0.02);
}
function mirror(p: Pix, o: Pose) {
  const wob = o.anim === 'flinch' ? (o.f ? 0.03 : -0.06) : 0;
  const q = (x: number, y: number) => rot(x, y, wob);
  // stand/feet
  p.next().poly(M.bronze, ...q(-0.3, 0), ...q(0.3, 0), ...q(0.2, -0.08), ...q(-0.2, -0.08));
  // gothic gold frame (pointed arch)
  const arch = (r: number, top: number) => [...q(-r, -0.08), ...q(r, -0.08), ...q(r, -1.05), ...q(r * 0.6, -1.3), ...q(0, -top), ...q(-r * 0.6, -1.3), ...q(-r, -1.05)];
  p.next({ grain: 0.12 }).poly(M.gold, ...arch(0.34, 1.5));
  p.next({ lift: 0.1 }).poly(M.mirror, ...arch(0.26, 1.38));
  // reflection: the hero's cone hood in shadow
  p.next({ shade: 'flat' }).poly(M.hood, ...q(-0.1, -0.12), ...q(0.12, -0.12), ...q(0.1, -0.5), ...q(0.06, -0.62), ...q(0.0, -0.95), ...q(-0.06, -0.62), ...q(-0.12, -0.5));
  p.dot(M.porc, 3, ...q(-0.03, -0.7)).dot(M.porc, 3, ...q(0.03, -0.7));
  // shine streaks
  p.next({ shade: 'glow', rim: false, outline: false }).poly(M.mirror, ...q(0.05, -1.2), ...q(0.12, -1.2), ...q(-0.12, -0.3), ...q(-0.19, -0.3));
  for (const [x, y] of [[-0.3, -0.5], [0.3, -0.5], [-0.3, -0.95], [0.3, -0.95], [0, -1.45]] as const) p.dot(M.gold, 4, ...q(x, y)).dot(M.red, 3, ...q(x, y + 0.03));
  if (o.anim === 'flinch' || o.anim === 'dead') p.lines(M.ink, 1, ...q(-0.1, -0.9), ...q(0.05, -0.75), ...q(-0.02, -0.6), ...q(0.12, -0.45));
}

export const SPECS: Record<Look, Spec> = {
  // w/h/mid/head follow the v4 cutouts (the procedural painters only draw until the art loads)
  monk: { w: 1.1, h: 1.18, ax: 0.6, mid: 0.55, head: [0.05, 0.85], paint: monk },
  acolyte: { w: 1.9, h: 1.22, ax: 0.6, mid: 0.55, head: [0.12, 1.08], paint: acolyte },
  knight: { w: 1.3, h: 1.3, ax: 0.6, mid: 0.65, head: [0.05, 1.18], paint: templar },
  hound: { w: 1.55, h: 0.84, ax: 0.75, mid: 0.42, head: [0.6, 0.5], paint: hound },
  wraith: { w: 1.2, h: 1.34, ax: 0.6, mid: 0.7, head: [0.15, 1.2], paint: saint },
  brute: { w: 2.2, h: 1.85, ax: 1.1, mid: 0.9, head: [0.55, 1.35], paint: brute },
  masonry: { w: 1.1, h: 1.1, ax: 0.55, mid: 0.4, head: [0, 0.4], paint: masonry },
  cage: { w: 1.3, h: 1.2, ax: 0.65, mid: 0.45, head: [0.22, 0.58], paint: cage },
  mirror: { w: 1.1, h: 1.5, ax: 0.55, mid: 0.7, head: [0, 0.75], paint: mirror },
};

/** Which look a foe gets (the monk splits into puppet monks and censer acolytes by id). */
export const lookOf = (kind: Kind, id: number): Look => (kind === 'monk' && id % 3 === 2 ? 'acolyte' : kind);

/** Paint one frame into a fresh buffer at `u` art px per unit. */
export function paintFoe(look: Look, o: Pose, u: number): Pix {
  const s = SPECS[look];
  const pad = 2;
  const w = Math.ceil(s.w * u) + pad * 2,
    h = Math.ceil(s.h * u) + pad * 2;
  const p = new Pix(w, h, Math.round(s.ax * u) + pad, h - pad, u);
  s.paint(p, o);
  return p;
}
