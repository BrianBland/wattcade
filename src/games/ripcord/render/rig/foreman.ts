// RIPCORD Bestiary: the Foreman (`foundry-abbot`), a furnace on two short legs with a sledge as long as he is, hung
// together from his own limbs (limbs.ts; cut by tools/ripcord-art/limbs.py). Both fists stay on the hammer's shaft: the
// hammer goes where the blow takes it and his arms bend after it. Between blows it rides on his shoulder; he hefts it,
// shifts his weight and stamps. A `slag` swings it up over his head and down on the floor ahead; a `stomp` takes him off
// the ground and brings all of him down behind it. Beaten, he sinks and leans on it. Pure pose maths; foeBoss.ts draws it.
import { hound, type HoundLimb } from './hound';
import { ease, footfall, mix, playBeats, pointOf, type Beat, type Hang, type Keys, type P2, type Placed, type Rig } from './limbs';
import { apart, dart, doing, hangOn, idling, jolt, landing, reach, ticks, toward, type BodyIn, type Bones, type Goes } from './puppet';

const REF = 224;
/** Back to front. */
const ORDER = ['dog', 'dogJaw', 'dogHead', 'tongs', 'upperB', 'shinF', 'thighF', 'footF', 'shinR', 'thighR', 'footR', 'torso', 'belt', 'head', 'hammer', 'foreB', 'upperA', 'foreA'] as const;
type Limb = (typeof ORDER)[number];
export const FOREMAN: Rig<Limb> = { sheet: 'foundry-abbot', ref: REF, order: ORDER };

const HANG: Partial<Record<Limb, Hang<Limb>>> = {
  torso: ['belt', 0, -5],
  thighR: ['belt', -55, 45],
  thighF: ['belt', 90, 40],
  tongs: ['belt', -104, 16],
  head: ['torso', -89, -184],
  upperA: ['torso', -134, -148],
  upperB: ['torso', 18, -156],
};
/** Shoulder to elbow to fist; hip to knee to ankle; his ankle's height over the floor. */
const ARM: Record<'A' | 'B', Bones> = { A: [[-3, 63], [38, 62]], B: [[26, 38], [62, 68]] },
  LEG: Record<'F' | 'R', Bones> = { F: [[53, 57], [0, 30]], R: [[-56, 52], [-19, 30]] },
  ANKLE = 24;
/** The way the shaft runs from its head as painted. */
const SHAFT: P2 = [0.968, 0.25];

/** `h`: his hips; `m`: the hammer's grip off them, and its turn; `gA`, `gB`: how far down the shaft each fist is from
 *  there; `r`, `f`: his ankles; `up`: all of him off the floor. */
type C = 'hx' | 'hy' | 'up' | 'belt' | 'torso' | 'head' | 'mx' | 'my' | 'ma' | 'gA' | 'gB' | 'tongs' | 'rx' | 'ry' | 'fx' | 'fy';
/** The hammer on his back shoulder, both fists low on it. */
const REST: Keys<C> = {
  hx: 0, hy: -150, up: 0, belt: 0.08, torso: 0.56, head: 0.06,
  mx: 58, my: -132, ma: 0.46, gA: 28, gB: 74, tongs: 0,
  rx: -120, ry: 0, fx: 138, fy: 0,
}; // prettier-ignore
/** Off his shoulder and out ahead of him, on its way up (his far fist would go through its own shoulder otherwise). */
const LIFTED: Partial<Keys<C>> = { hx: -8, hy: -138, torso: 0.36, mx: 92, my: -214, ma: 0.5, gA: 0, gB: 72, rx: -130, fx: 146 };
/** Up over his head, his weight back. */
const RAISED: Partial<Keys<C>> = {
  hx: -22, hy: -146, belt: 0.02, torso: -0.06, head: -0.06, mx: -82, my: -292, ma: 0.02, gA: -58, gB: 60, tongs: 0.3, rx: -138, fx: 150,
}; // prettier-ignore
/** Down on the floor ahead, his whole weight on it. */
const SLAMMED: Partial<Keys<C>> = {
  hx: 34, hy: -132, belt: 0.13, torso: 1.16, head: 0.3, mx: 214, my: 14, ma: 3.27, gA: 150, gB: 6, tongs: -0.5, rx: -150, fx: 172,
}; // prettier-ignore
const CROUCHED: Partial<Keys<C>> = { hx: -16, hy: -112, torso: 0.62, head: 0.1, mx: 20, my: -96, ma: 0.7, gA: 20, gB: 80, tongs: 0.2, rx: -132, fx: 152 };
/** Off the floor, his knees up, the hammer over him. */
const FLUNG: Partial<Keys<C>> = { up: 218, hx: 10, hy: -160, torso: 0.14, head: 0.1, mx: -60, my: -292, ma: 0.35, gA: -40, gB: 66, tongs: 1.1, rx: -84, ry: -34, fx: 116, fy: -52 };
/** On his knees, propped on his hammer. */
const BEATEN: Partial<Keys<C>> = { hx: -20, hy: -98, belt: 0.08, torso: 0.86, head: 0.5, mx: 138, my: -106, ma: 3.86, gA: 112, gB: 60, tongs: 0.1, rx: -150, fx: 152 };
/** What hangs from him follows late (s). */
const LAG: Partial<Keys<C>> = { tongs: 0.07, head: 0.02 };

/** A blow `s` seconds in, of `wind` seconds' warning. */
function blow(kind: string, s: number, wind: number): Keys<C> {
  const hit = wind - 0.01;
  const row: Beat<C>[] =
    kind === 'stomp'
      ? [[wind * 0.36, CROUCHED], [wind * 0.54, { ...LIFTED, up: 120, hy: -150, ry: -10, fy: -10 }], [wind * 0.76, FLUNG], [hit, { ...SLAMMED, hy: -112, my: -4, rx: -138, fx: 178 }, 'snap'], [wind + 0.42, { ...SLAMMED, hy: -118, my: 2, rx: -138, fx: 178 }], [wind + 1.05, {}]]
      : [[wind * 0.26, LIFTED], [wind * 0.54, RAISED], [hit - 0.13, { ...RAISED, hx: -30, torso: -0.16, my: -300, ma: -0.16, fy: -30 }], [hit, SLAMMED, 'snap'], [wind + 0.42, SLAMMED], [wind + 1.05, {}]];
  return playBeats<C>(REST, row, s, LAG);
}

/** What he does between blows: he breathes, rocks from foot to foot, hefts the hammer and lets it drop back on his
 *  shoulder, stamps, and looks about. */
function idle(k: Keys<C>, t: number, m: number, second: boolean) {
  const w = (hz: number, at: number) => Math.sin(t * hz + at) * m;
  k.hx += 11 * w(1.3, 0);
  k.hy += 4 * w(2.6, 0.5);
  k.belt += 0.035 * w(1.3, 0.6);
  k.torso += 0.05 * w(1.3, -0.4) + 0.025 * w(2.6, 1);
  k.head += 0.34 * ticks(t, 1.15) * Math.max(0.4, m);
  // (up off his shoulder, and down on it again)
  const heft = dart(t, 3.4, 0.8, 0.9) * m;
  k.my += 5 * w(2.6, 0.9) - 46 * heft;
  k.mx += 6 * w(1.3, 0.3) + 36 * heft;
  k.ma += 0.05 * w(1.3, 1) + 0.5 * heft;
  k.torso -= 0.08 * heft;
  k.hy += 7 * heft;
  const front = dart(t, 4.7, 2.2, 0.5) * m,
    rear = dart(t, 4.7, 4.5, 0.5) * m;
  k.fy -= 42 * front;
  k.ry -= 38 * rear;
  k.hx += 12 * (rear - front);
  k.tongs += 0.3 * w(2.2, 0) + 0.3 * (front + rear);
  if (second && Math.sin(t * 23) > 0.86) (k.torso += 0.03 * m), (k.head += 0.08 * m);
}

/** Every limb of him, off his feet (px of the art, y down, facing +x). */
export function foremanPose(p: BodyIn): Record<Limb, Placed> {
  const is = doing(p),
    { walks, go, trail } = is;
  const k = is.swing ? blow(p.attack!.kind, p.attack!.s, p.attack!.wind) : { ...REST };
  toward(k, { ...FLUNG, up: 0 }, is.air);
  // (up in front of him, and down the same way: LIFTED)
  const over = Math.sin(Math.PI * ease(is.air));
  k.mx += 78 * over;
  k.my -= 46 * over;
  toward(k, BEATEN, is.down);
  const { rx: r0, ry: r1, fx: f0, fy: f1 } = k;
  idle(k, ...idling(p, is), !!p.second);
  k.rx = mix(k.rx, r0, walks);
  k.ry = mix(k.ry, r1, walks);
  k.fx = mix(k.fx, f0, walks);
  k.fy = mix(k.fy, f1, walks);
  // ---- his walk: short planted strides, his belly rolling over them ----
  const step = 48,
    ph = ((p.walk?.d ?? 0) * REF) / (4 * step);
  if (go > 0) {
    const [rx, ry] = footfall(ph, step, 34),
      [fx, fy] = footfall(ph + 0.5, step, 34);
    k.rx += rx * go;
    k.ry += ry * go;
    k.fx += fx * go;
    k.fy += fy * go;
    const roll = Math.sin(ph * Math.PI * 2) * go,
      fall = Math.cos(ph * Math.PI * 4) * go;
    k.hy += 7 * fall;
    k.belt += 0.07 * roll;
    k.torso += 0.09 * roll;
    k.head -= 0.05 * roll;
    k.my += 9 * Math.cos(ph * Math.PI * 4 - 0.7) * go;
    k.ma -= 0.08 * roll;
    k.tongs += 0.4 * roll;
  }
  k.torso += 0.12 * trail;
  k.tongs += 0.4 * trail;
  // ---- a blow on him: his head snaps back, then his belly takes it, then the hammer jumps ----
  const hit = jolt(p);
  if (hit) {
    k.hx -= 16 * hit(0);
    k.hy += 12 * hit(0.03);
    k.torso -= 0.24 * hit(0);
    k.belt += 0.1 * hit(0.05);
    k.head -= 0.6 * hit(0.01);
    k.my -= 26 * hit(0.05);
    k.ma += 0.3 * hit(0.06);
    k.tongs += 0.8 * hit(0.06);
  }
  const q = landing(p);
  if (q) {
    k.hy += 46 * q;
    k.torso += 0.24 * q;
    k.head += 0.3 * q;
    k.my += 34 * q;
    k.tongs -= 0.6 * q;
  }
  k.fy = Math.min(0, k.fy);
  k.ry = Math.min(0, k.ry);
  const out = hang(k);
  hound(out, p, is, { head: [12, -136], jaw: [16, -128], at: -206 }, (p.rise ?? 0) * REF);
  return p.dying >= 0 ? apart(FOREMAN, out, GOES, p.dying) : out;
}

/** Hang him together: hips, belly and head; his legs down to his feet; the hammer, and his arms out to it. */
function hang(k: Keys<C>): Record<Limb, Placed> {
  const out = { belt: { x: k.hx, y: k.hy - k.up, a: k.belt } } as unknown as Record<Limb, Placed>;
  hangOn(out, HANG, { torso: k.torso, head: k.head, tongs: k.tongs });
  for (const q of ['F', 'R'] as const) {
    const lift = q === 'F' ? k.fy : k.ry,
      ankle: P2 = [q === 'F' ? k.fx : k.rx, lift - k.up - ANKLE];
    const turned = reach(out, `thigh${q}`, `shin${q}`, ankle, LEG[q], q === 'F' ? 1 : -1);
    // (flat on the floor; his toes hang as he lifts it)
    out[`foot${q}`] = { x: ankle[0], y: ankle[1], a: turned * 0.5 * ease(-(lift - k.up) / 50) };
  }
  out.hammer = { x: k.hx + k.mx, y: k.hy - k.up + k.my, a: k.ma };
  reach(out, 'upperA', 'foreA', pointOf(out.hammer, SHAFT[0] * k.gA, SHAFT[1] * k.gA), ARM.A, -1);
  reach(out, 'upperB', 'foreB', pointOf(out.hammer, SHAFT[0] * k.gB, SHAFT[1] * k.gB), ARM.B, -1);
  return out;
}

/** How he comes apart: the hammer goes first and lands last; his belly drops where he stood. */
const GOES: Goes<Limb> = {
  hammer: [0, 170, -560, 5.2, 0.4], foreA: [0.06, -190, -320, -5], foreB: [0.1, 220, -260, 5], head: [0.18, -60, -480, -6],
  upperA: [0.26, -200, -180, -4], upperB: [0.3, 190, -170, 4], tongs: [0.3, -160, -120, 6],
  torso: [0.5, 50, -120, 1.5, 0.5], belt: [0.64, -20, 0, -0.3],
  thighF: [0.72, 120, -40, 2], thighR: [0.72, -120, -40, -2], shinF: [0.76, 60, 0, 1], shinR: [0.76, -60, 0, -1], footF: [0.78, 20, 0, 0], footR: [0.78, -20, 0, 0],
  dog: [0.55, -150, -200, -1.4, -0.4], dogHead: [0.6, -60, -320, -5], dogJaw: [0.6, 40, -260, 6],
}; // prettier-ignore

/** Points on him that others need, off his feet: the middle of his chest plate, his hammer's head, and the furnace. */
export const foremanPoints = (at: Record<Limb, Placed>) => ({
  chest: pointOf(at.torso, -30, -132),
  hammer: pointOf(at.hammer, -166, -34),
  furnace: pointOf(at.torso, 8, -54),
});
