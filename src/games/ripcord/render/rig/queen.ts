// RIPCORD Bestiary: the Scrap Queen (`ossuary-queen`), a doll on a throne of scrap with a scythe on a crane's arm over it,
// hung together from its own limbs (limbs.ts; cut by tools/ripcord-art/limbs.py). The throne stands on its base and rocks
// on it; she sits on it and never leaves it; the crane hangs its blade out over whoever stands before her. A `sweep`
// draws the crane up and back and brings the blade down to rake the floor while she throws herself out along it; a `barrage` turns the gun
// on top of the throne about and fires it over her raised hand. To move, the blade bites the floor ahead and hauls the
// throne up to it. Beaten, the crane drops and she hangs off the seat. Pure pose maths; foeBoss.ts draws it.
import { clamp, ease, footfall, mix, playBeats, pointOf, type Beat, type Hang, type Keys, type P2, type Placed, type Rig } from './limbs';
import { apart, dart, doing, hangOn, idling, jolt, landing, reach, ticks, toward, type BodyIn, type Bones, type Goes } from './puppet';

const REF = 224;
/** Back to front. */
const ORDER = [
  'dollB', 'dollA', 'blade', 'wrist', 'fore', 'boom', 'turret', 'seat', 'base', 'thighF', 'shinF', 'footF', 'upperF', 'foreF', 'torso', 'hair', 'head',
  'thighN', 'shinN', 'footN', 'upperN', 'foreN',
] as const; // prettier-ignore
type Limb = (typeof ORDER)[number];
/** (Her far leg's art serves for both.) */
export const QUEEN: Rig<Limb> = { sheet: 'ossuary-queen', ref: REF, order: ORDER, art: { thighF: 'thigh', shinF: 'shin', footF: 'foot', thighN: 'thigh', shinN: 'shin', footN: 'foot' } };

const HANG: Partial<Record<Limb, Hang<Limb>>> = {
  seat: ['base', -89, -105],
  turret: ['seat', 50, -294],
  boom: ['seat', 72, -302],
  dollA: ['seat', -62, 6],
  dollB: ['seat', -60, 12],
};
const ON_HER: Partial<Record<Limb, Hang<Limb>>> = {
  head: ['torso', 146, 16],
  hair: ['head', -2, -12],
  upperF: ['torso', 128, 24],
  upperN: ['torso', 90, -16],
};
/** Each of her bones and the crane's, joint to joint; her hip off her waist. */
const CRANE: Bones = [[147, 82], [177, 171]],
  WRIST: P2 = [59, 99],
  FAR: Bones = [[120, 37], [106, 46]],
  NEAR: Bones = [[-86, -43], [-59, 34]],
  LEG: Bones = [[91, 70], [60, 76]],
  HIP: P2 = [18, 8];

/** `hx`: the throne along the floor; `up`: off it; `base`, `seat`: how it tips; `d`, `l`: where the crane's wrist is from
 *  its shoulder (which way, how far); `w`, `b`: its wrist and its blade; `gun`: the turret; `p`: her waist off its place on
 *  the seat; `t`, `head`, `hair`; `n`, `f`: her near and far hand off the seat's joint; `j`, `k`: her near and far foot off
 *  the base, and how each is turned. */
type C = 'hx' | 'up' | 'base' | 'seat' | 'd' | 'l' | 'w' | 'b' | 'gun' | 'px' | 'py' | 't' | 'head' | 'hair' | 'nx' | 'ny' | 'fx' | 'fy' | 'jx' | 'jy' | 'ja' | 'kx' | 'ky' | 'ka' | 'doll';
/** Sat back on her throne, one foot swinging, the blade hanging out over whoever stands before her. */
const REST: Keys<C> = {
  hx: 0, up: 0, base: 0, seat: 0, d: -0.12, l: 310, w: -0.3, b: 1.05, gun: 0,
  px: 0, py: 0, t: -1.32, head: 0, hair: -0.95, nx: -14, ny: -156, fx: 172, fy: -140,
  jx: 74, jy: -148, ja: 0.35, kx: 92, ky: -84, ka: 0, doll: 0,
}; // prettier-ignore
/** The crane drawn up and back, she with it. */
const RAISED: Partial<Keys<C>> = {
  seat: -0.05, d: -2.72, l: 236, w: -1.1, b: -0.3, gun: -0.2, px: -2, t: -1.5, head: -0.16, hair: -1.2, fx: 120, fy: -330, nx: -24, ny: -160, doll: 0.3,
}; // prettier-ignore
/** The blade on the floor, she out along the arm as far as she goes. */
const SWEPT: Partial<Keys<C>> = {
  hx: 6, seat: 0.03, d: 0.663, l: 411, w: 0, b: 0, gun: 0.1, px: 16, py: -6, t: -0.08, head: 0.02, hair: 0, nx: -14, ny: -154, fx: 384, fy: -26,
  jx: 46, jy: -150, ja: 0, kx: 128, ky: -77, ka: 0, doll: -0.4,
}; // prettier-ignore
/** The gun about, her hand up to give the word. */
const AIMED: Partial<Keys<C>> = { seat: -0.04, d: -2.6, l: 240, w: -1, b: 0.5, gun: 1.72, t: -1.42, head: -0.12, fx: 150, fy: -340, doll: 0.2 };
const FIRED: Partial<Keys<C>> = { ...AIMED, seat: -0.07, t: -0.95, head: 0.06, px: 4, fx: 262, fy: -200 };
const FLUNG: Partial<Keys<C>> = { base: -0.07, seat: -0.08, d: -1.1, l: 330, w: -0.9, b: 0.5, t: -1.55, head: -0.25, hair: -1.7, nx: -14, ny: -156, fx: 90, fy: -350, jx: 96, jy: -170, ja: 0.6, kx: 118, ky: -128, ka: 0.6, doll: 0.7 };
/** The crane down on the floor, she off the front of the seat. */
const BEATEN: Partial<Keys<C>> = { base: 0, seat: 0.1, d: 0.95, l: 360, w: -0.62, b: 0.02, gun: -0.5, px: 20, py: 4, t: 0.16, head: 0.72, hair: 0.35, nx: 80, ny: -60, fx: 196, fy: -14, jx: 40, jy: -128, ja: 0.3, kx: 104, ky: -84, ka: 0.1, doll: -0.6 };
const LAG: Partial<Keys<C>> = { b: 0.03, hair: 0.09, head: 0.02, fx: 0.02, fy: 0.02 };

/** Seconds between the shells of a volley leaving, and each one's flight (run/slam.ts). */
const SHELLS = { gap: 0.07, flight: 0.5 };

/** A blow `s` seconds in, of `wind` seconds' warning. */
function blow(kind: string, s: number, wind: number): Keys<C> {
  const hit = wind - 0.01,
    out = Math.max(0.12, wind - SHELLS.flight);
  const row: Beat<C>[] =
    kind === 'barrage'
      ? [[out - 0.06, AIMED], [out + 0.08, FIRED, 'snap'], [wind + 0.4, FIRED], [wind + 1.1, {}]]
      : [[wind * 0.55, RAISED], [hit - 0.13, { ...RAISED, seat: -0.08, d: -2.86, b: -0.5, t: -1.58 }], [hit, { ...SWEPT, d: 0.8, l: 353, fx: 330, fy: -50 }, 'snap'], [wind + 0.22, SWEPT], [wind + 0.5, SWEPT], [wind + 1.15, {}]];
  const k = playBeats<C>(REST, row, s, LAG);
  if (kind === 'barrage')
    // (each shell kicks the gun back and rocks the throne)
    for (let i = 0; i < 3; i++) {
      const q = s - out - SHELLS.gap * i;
      if (q < 0) continue;
      k.gun -= 0.42 * Math.exp(-q / 0.07);
      k.seat -= 0.022 * Math.exp(-q / 0.12);
    }
  return k;
}

/** What it does between blows: the crane sways and its blade turns over, the gun looks about; she tilts her head, drums
 *  her fingers, swings her foot, and points at him; the dolls in the scrap reach out. */
function idle(k: Keys<C>, t: number, m: number, second: boolean) {
  const w = (hz: number, at: number) => Math.sin(t * hz + at) * m;
  k.d += 0.1 * w(0.9, 0);
  k.l += 16 * w(1.3, 1);
  k.w += 0.16 * w(1.1, 0.8);
  k.b += 0.3 * w(1.1, 2) + 0.5 * dart(t, 5.7, 2.6, 1.2) * m;
  k.gun += 0.5 * ticks(t, 1.9, 6.1) * Math.max(0.4, m);
  k.seat += 0.008 * w(1.6, 0);
  k.t += 0.07 * w(1.2, 0.3) + 0.02 * w(2.4, 1);
  k.head += 0.46 * ticks(t, 1.3, 2.3) * Math.max(0.4, m) - 0.05 * w(1.2, 0.3);
  k.hair += 0.1 * w(1.5, 1.4);
  const points = dart(t, 6.4, 1.4, 1.5) * m;
  k.fx += 84 * points + 4 * w(1.2, 0.3);
  k.fy -= 130 * points + 9 * Math.max(0, Math.sin(t * 9)) * m;
  k.t += 0.16 * points;
  k.jx += 14 * w(2.6, 0);
  k.jy += 5 * w(2.6, 1.2);
  k.ja += 0.22 * w(2.6, 2.2);
  k.doll += 0.5 * w(1.7, 0) + 0.7 * dart(t, 4.4, 0.4, 0.9) * m;
  if (second && Math.sin(t * 23) > 0.86) (k.seat += 0.012 * m), (k.head += 0.1 * m), (k.gun += 0.12 * m);
}

/** Every limb of it, off the throne's feet (px of the art, y down, facing +x). */
export function queenPose(p: BodyIn): Record<Limb, Placed> {
  const is = doing(p),
    { trail } = is,
    // (a shove does not count: only a throne on its way somewhere)
    go = is.go * ease(clamp((Math.abs(is.v) - 0.3) / 0.5));
  const k = is.swing ? blow(p.attack!.kind, p.attack!.s, p.attack!.wind) : { ...REST };
  toward(toward(k, FLUNG, is.air), BEATEN, is.down);
  idle(k, ...idling(p, is), !!p.second);
  let bite: P2 | null = null;
  // ---- it moves: the blade bites the floor ahead and hauls, the throne tips after it and drops ----
  if (go > 0) {
    const step = 64,
      ph = ((p.walk?.d ?? 0) * REF) / (4 * step),
      [x, y] = footfall(ph, step, 90),
      pull = Math.sin((ph + 0.1) * Math.PI * 2);
    bite = [262 + x, y - 154];
    toward(k, { w: 0, b: 0, t: -1.02, fx: 230, fy: -150 }, go);
    k.base += 0.022 * pull * go;
    k.seat += 0.03 * Math.sin((ph + 0.02) * Math.PI * 2) * go;
    k.t += 0.12 * pull * go;
    k.head -= 0.1 * pull * go;
    k.gun += 0.2 * pull * go;
    k.jy += 10 * pull * go;
  }
  k.hair += 0.4 * trail;
  // ---- a blow on it: her head snaps back, then the throne rocks, then the crane jumps ----
  const hit = jolt(p);
  if (hit) {
    k.t -= 0.3 * hit(0);
    k.head -= 0.6 * hit(0.01);
    k.hair += 0.7 * hit(0.07);
    k.fx -= 60 * hit(0.03);
    k.fy -= 70 * hit(0.03);
    k.jy -= 26 * hit(0.03);
    k.seat -= 0.045 * hit(0.02);
    k.hx -= 9 * hit(0.02);
    k.gun += 0.7 * hit(0.05);
    k.d -= 0.16 * hit(0.05);
    k.b += 0.5 * hit(0.07);
    k.doll += 1.2 * hit(0.04);
  }
  const q = landing(p);
  if (q) {
    k.seat += 0.05 * q;
    k.t += 0.5 * q;
    k.head += 0.4 * q;
    k.hair -= 0.6 * q;
    k.l -= 50 * q;
    k.b += 0.5 * q;
    k.gun += 0.5 * q;
  }
  const out = hang(k, bite, go);
  return p.dying >= 0 ? apart(QUEEN, out, GOES, p.dying) : out;
}

/** Hang it together: the throne, its gun and its crane (its wrist part of the way, `bitten`, to where the blade bites the
 *  floor); she on it; her hands and feet where they are put. */
function hang(k: Keys<C>, bite: P2 | null, bitten: number): Record<Limb, Placed> {
  const out = { base: { x: k.hx, y: -k.up, a: k.base } } as unknown as Record<Limb, Placed>;
  const tip = k.base + k.seat;
  hangOn(out, HANG, { seat: tip, turret: tip + k.gun, dollA: tip + 0.35 * k.doll, dollB: tip - 0.3 * k.doll });
  // ---- the crane ----
  const x = out.boom.x + k.l * Math.cos(k.d),
    y = out.boom.y + k.l * Math.sin(k.d);
  reach(out, 'boom', 'fore', bite ? [mix(x, bite[0], ease(bitten)), mix(y, bite[1], ease(bitten))] : [x, y], CRANE, 1);
  const [wx, wy] = pointOf(out.fore, CRANE[1][0], CRANE[1][1]);
  out.wrist = { x: wx, y: wy, a: k.w };
  // (the blade stays out of the floor, however the throne rocks)
  const [bx, by] = pointOf(out.wrist, ...WRIST);
  out.blade = { x: bx, y: Math.min(by, -54), a: k.b };
  // ---- she ----
  const [sx, sy] = pointOf(out.seat, 40 + k.px, -132 + k.py);
  out.torso = { x: sx, y: sy, a: tip + k.t };
  hangOn(out, ON_HER, { head: tip + k.head, hair: tip + k.hair });
  const at = (px: number, py: number) => pointOf(out.seat, px, py);
  reach(out, 'upperF', 'foreF', at(k.fx, k.fy), FAR, -1);
  reach(out, 'upperN', 'foreN', at(k.nx, k.ny), NEAR, -1);
  for (const [n, fx, fy, a] of [['N', k.jx, k.jy, k.ja], ['F', k.kx, k.ky, k.ka]] as const) {
    out[`thigh${n}`] = { x: sx + HIP[0], y: sy + HIP[1], a: 0 };
    const [ax, ay] = pointOf(out.base, fx, fy);
    reach(out, `thigh${n}`, `shin${n}`, [ax, ay], LEG, 1);
    const [ex, ey] = pointOf(out[`shin${n}`], LEG[1][0] * out[`shin${n}`].long![0], LEG[1][1] * out[`shin${n}`].long![0]);
    out[`foot${n}`] = { x: ex, y: ey, a: tip + a };
  }
  return out;
}

/** How it comes apart: the crane falls off it, she is thrown clear, the throne drops where it stood. */
const GOES: Goes<Limb> = {
  blade: [0, 260, -360, 6], wrist: [0.06, 190, -300, -5], fore: [0.1, 130, -260, 3, 0.3], boom: [0.2, -140, -260, -2.4, 0.4], turret: [0.26, -200, -420, -5],
  head: [0.16, 160, -460, 6], hair: [0.2, 90, -420, 4], upperF: [0.2, 260, -300, 6], foreF: [0.12, 320, -340, 7], upperN: [0.24, -220, -300, -6], foreN: [0.14, -260, -320, -7],
  torso: [0.34, 130, -220, 3], thighF: [0.4, 180, -160, 4], shinF: [0.36, 230, -180, 5], footF: [0.34, 260, -160, 6], thighN: [0.42, 90, -200, -4], shinN: [0.38, 150, -240, 5], footN: [0.36, 200, -260, -6],
  seat: [0.62, -30, -40, -0.7, -0.5], base: [0.8, 0, 0, 0], dollA: [0.5, -170, -260, -5], dollB: [0.54, -200, -200, 5],
}; // prettier-ignore

/** Points on it that others need, off its feet: the plate on her chest, the blade, and the gun's muzzle. */
export const queenPoints = (at: Record<Limb, Placed>) => ({
  chest: pointOf(at.torso, 84, 6),
  blade: pointOf(at.blade, 96, 34),
  muzzle: pointOf(at.turret, -74, -44),
});
