// RIPCORD Bestiary: the Broker (`market-saint`), a four-armed trader on stilts, hung together from his own limbs
// (limbs.ts; cut by tools/ripcord-art/limbs.py). Between blows he shifts from stilt to stilt and stamps, his arms
// hold out their wares in turn, the claw feints, his head ticks from one thing to the next and a coin turns in his hand. A `grab` winds up on one stilt with the claw cocked
// over his head and comes down on him, stilt and claw together; a `barrage` rears back and flings the trays' loads over
// his head one arm after the other, each as its shell leaves. Hits snap him back, plates off him bring him to his knees,
// and at the end he comes apart at the joints. Pure pose maths; foeBoss.ts draws it.
import { hash } from '../art';
import { LIMBS } from './foeArt';
import { clamp, ease, footfall, legTo, loose, mix, playBeats, pointOf, type Beat, type Hang, type Keys, type P2, type Placed, type Rig } from './limbs';

const REF = 224;
/** Back to front. */
const ORDER = ['upperC', 'foreC', 'holo', 'thighF', 'shinF', 'footF', 'spine', 'coat', 'motor', 'shinR', 'footR', 'thighR', 'upperB', 'foreB', 'coins', 'upperA', 'foreA', 'wares', 'head', 'chest', 'upperD', 'foreD', 'coin', 'claw'] as const;
type Limb = (typeof ORDER)[number];
export const BROKER: Rig<Limb> = { sheet: 'market-saint', ref: REF, order: ORDER, art: { footF: 'foot', footR: 'foot' } };

const HANG: Record<Exclude<Limb, 'coat' | 'shinF' | 'shinR' | 'footF' | 'footR'>, Hang<Limb>> = {
  spine: ['coat', -9, -11],
  motor: ['coat', 43, 7],
  thighF: ['coat', 37, 8],
  thighR: ['coat', -38, 42],
  chest: ['spine', -43, -27],
  head: ['chest', 70, -24],
  upperA: ['chest', 5, -63],
  foreA: ['upperA', -53, -69],
  wares: ['foreA', -53, -36],
  upperB: ['chest', 5, -63],
  foreB: ['upperB', -73, 25],
  coins: ['foreB', -45, 23],
  upperC: ['chest', 70, -68],
  foreC: ['upperC', 51, -15],
  holo: ['foreC', 25, -47],
  upperD: ['chest', 90, -1],
  foreD: ['upperD', 65, 40],
  claw: ['foreD', 35, 25],
  coin: ['claw', 36, 55],
};
/** His legs' bones as painted: hip to knee, knee to ankle; and his ankle's height over the floor. */
const THIGH = { F: [72, 82], R: [23, 82] } as const,
  SHIN = { F: [179, 142], R: [-36, 196] } as const,
  ANKLE = 17;
/** His coat, hips to hem. */
const COAT = 212;

/** `h`: his hips; `u`, `f`: an arm's two bones, `w`: what it carries; `r`, `f`: his rear and front ankles (up is < 0);
 *  `out`: how far his front stilt is drawn out. */
type C = 'hx' | 'hy' | 'out' | 'coat' | 'spine' | 'chest' | 'head' | 'uA' | 'fA' | 'wA' | 'uB' | 'fB' | 'wB' | 'uC' | 'fC' | 'wC' | 'uD' | 'fD' | 'wD' | 'rx' | 'ry' | 'fx' | 'fy';
const REST: Keys<C> = {
  hx: 0, hy: -262, out: 0.82, coat: 0.38, spine: 1.2, chest: -0.6, head: -0.22,
  uA: 0.33, fA: -0.45, wA: 0,
  uB: -0.95, fB: 0.7, wB: 0,
  uC: 0.42, fC: -0.42, wC: -0.04,
  uD: 0.35, fD: -0.85, wD: -0.6,
  rx: -104, ry: 0, fx: 108, fy: 0,
}; // prettier-ignore
/** On his knees, everything hanging. */
const BEATEN: Partial<Keys<C>> = {
  hx: -14, hy: -158, coat: 0.45, spine: 1.6, chest: 0.05, head: 0.42,
  uA: -0.75, fA: -1.0, wA: -0.5, uB: -1.35, fB: 0.1, wB: -0.28, uC: 1.0, fC: 0.95, wC: 0.8, uD: 0.75, fD: 0.55, wD: 0.35,
  rx: -150, fx: 120,
}; // prettier-ignore
/** In the air: his stilts trail under him and every arm is thrown up. */
const LEAPT: Partial<Keys<C>> = {
  coat: 0.55, chest: -0.45, head: 0, uA: 0.7, fA: 0.1, uB: 0.1, fB: 0.3, uC: -0.35, fC: -0.3, uD: -0.7, fD: -0.9, wD: -0.7, rx: -120, ry: -70, fx: 60, fy: -120,
}; // prettier-ignore

/** The claw: up on one stilt, everything drawn back; then all of it at him. */
const COCKED: Partial<Keys<C>> = {
  hx: -36, hy: -318, coat: 0, spine: 0.32, chest: -1.24, head: -0.42,
  uA: 0.12, fA: 0.1, wA: 0.06, uB: -1.2, fB: 0.8, uC: 0.05, fC: -0.75, uD: -1.75, fD: -2.35, wD: -2.0,
  rx: -76, fx: 190, fy: -186,
}; // prettier-ignore
const LUNGED: Partial<Keys<C>> = {
  hx: 74, hy: -240, out: 1, coat: 0.7, spine: 1.75, chest: 0, head: 0,
  uA: 0, fA: 0, wA: 0, uB: 0, fB: 0, uC: 0, fC: 0, wC: 0, uD: 0, fD: 0, wD: 0,
  rx: -70, fx: 374, fy: 0,
}; // prettier-ignore
/** The volley: he sinks and rears back with every load behind him, then throws them over the top. */
const LOADED: Partial<Keys<C>> = {
  hx: -34, hy: -276, coat: 0.16, spine: 0.55, chest: -1.15, head: -0.5,
  uA: -0.45, fA: -0.75, wA: -0.42, uB: -0.55, fB: 0.95, wB: -0.35, uC: -1.0, fC: -1.0, wC: -0.4, uD: 0.05, fD: -0.35, wD: -0.5,
  rx: -92, fx: 92,
}; // prettier-ignore
const FLUNG: Partial<Keys<C>> = {
  hx: 40, hy: -286, coat: 0.62, spine: 1.5, chest: -0.28, head: -0.1,
  uA: 1.35, fA: 1.5, wA: 0.75, uB: 1.2, fB: 1.6, wB: 0.7, uC: 0.35, fC: 0.75, wC: 0.7, uD: -0.35, fD: -0.5, wD: -0.45,
  rx: -84, fx: 108,
}; // prettier-ignore
/** How long after his body each arm follows it, tip last (s). His claw and his feet keep time with the blow. */
const LAG: Partial<Keys<C>> = { head: 0.02, uA: 0.03, fA: 0.06, wA: 0.09, uB: 0.04, fB: 0.07, wB: 0.1, uC: 0.02, fC: 0.05, wC: 0.08, coat: 0.03 };
/** The volley leaves arm by arm: the far one, the high one, the low one. */
const VOLLEY: Partial<Keys<C>> = { ...LAG, uC: 0, fC: 0.02, wC: 0.03, uA: 0.07, fA: 0.09, wA: 0.1, uB: 0.14, fB: 0.16, wB: 0.17 };
/** Seconds a shell is in the air (run/slam.ts). */
const FLIGHT = 0.5;

/** A blow `s` seconds in, of `wind` seconds' warning. */
function blow(kind: string, s: number, wind: number): Keys<C> {
  if (kind === 'barrage') {
    const go = Math.max(0.12, wind - FLIGHT);
    return playBeats<C>(REST, [[go * 0.8, LOADED], [go, LOADED], [go + 0.1, FLUNG, 'spring'], [wind + 0.2, FLUNG], [wind + 0.85, {}]], s, VOLLEY);
  }
  const hit = wind - 0.02;
  return playBeats<C>(REST, [[wind * 0.5, COCKED], [hit - 0.1, { ...COCKED, uD: -1.95, fx: 176, fy: -198 }], [hit, LUNGED, 'spring'], [wind + 0.42, LUNGED], [wind + 1.0, {}]], s, LAG);
}

export type BrokerIn = {
  /** Show clock (s). */
  t: number;
  attack?: { kind: string; s: number; wind: number };
  /** Seconds since a blow landed on him, and since he landed (-1: not lately). */
  hitS: number;
  landS?: number;
  /** 0..1 beaten down, and 0..1 off the ground. */
  down?: number;
  air?: number;
  /** His walk: how far he has come (own units, the way he faces) and how fast (units a second). */
  walk?: { d: number; v: number };
  /** The last plates: he is shaky. */
  second?: boolean;
  /** Seconds since he fell apart (-1: alive), and how much he may move (reduced motion). */
  dying: number;
  motion?: number;
};

/** A quick reach and a slower return, once every `every` seconds from `at`: 0..1. */
function dart(t: number, every: number, at: number, len: number): number {
  const k = (((t + at) % every) + every) % every / len;
  return k >= 1 ? 0 : k < 0.3 ? ease(k / 0.3) : 1 - ease((k - 0.3) / 0.7);
}
/** What he does between blows (`m`: how much of it): he shifts from stilt to stilt and stamps, every arm sways with its
 *  load tipping against it, one after another they hold out what they have, and the claw feints. */
function idle(k: Keys<C>, t: number, m: number, second: boolean) {
  t *= second ? 1.4 : 1;
  const w = (hz: number, at: number) => Math.sin(t * hz + at) * m;
  k.hx += 17 * w(1.55, 0.6);
  k.hy += 9 * w(3.1, 0);
  k.chest += 0.06 * w(3.1, 0.7) + 0.05 * w(1.55, 0.2);
  k.coat += 0.07 * w(1.55, 1.6);
  // (the stilt his weight is off comes up and stamps down)
  const front = dart(t, 4.05, 2.4, 0.55) * m,
    rear = dart(t, 4.05, 0.4, 0.55) * m;
  k.fy -= 62 * front;
  k.fx += 10 * front;
  k.ry -= 56 * rear;
  k.hy -= 10 * (front + rear);
  const show = (at: number) => dart(t, 3.9, at, 1.3) * m;
  const a = show(0),
    b = show(1.3),
    c = show(2.6);
  k.uA += 0.2 * w(1.7, 0) + 0.55 * a;
  k.fA += -0.28 * w(1.7, 0.7) + 0.6 * a;
  k.wA += 0.09 * w(1.7, 2) + 0.12 * a;
  k.uB += 0.22 * w(1.35, 2) + 0.7 * b;
  k.fB += -0.32 * w(1.35, 2.7) - 0.5 * b;
  k.wB += 0.1 * w(1.35, 4) - 0.1 * b;
  k.uC += 0.18 * w(1.55, 4) - 0.35 * c;
  k.fC += -0.28 * w(1.55, 4.6) + 0.7 * c;
  k.wC += 0.09 * w(1.55, 6) + 0.12 * c;
  const jab = dart(t, 2.7, 0.9, 0.7) * m;
  k.uD += 0.2 * w(1.9, 1) - 0.25 * jab;
  k.fD += -0.3 * w(1.9, 1.8) + 0.75 * jab;
  k.wD += 0.25 * w(1.9, 2.8) + 0.5 * jab;
  k.chest += 0.09 * jab;
  // his head ticks from one thing to the next and holds there
  const n = Math.floor(t / 0.9),
    at = (i: number) => (hash(i * 3.7) - 0.45) * 0.42,
    q = ease(((t / 0.9) % 1) / 0.16);
  k.head += mix(at(n - 1), at(n), q) * Math.max(0.4, m);
  // (something in him slips, once a second or so)
  if (second && hash(Math.floor(t * 6)) < 0.16) (k.chest += 0.05 * m), (k.uA -= 0.09 * m), (k.uC += 0.08 * m);
}

/** Every limb of him, off his feet (px of the art, y down, facing +x). */
export function brokerPose(p: BrokerIn): Record<Limb, Placed> {
  const m = p.motion ?? 1,
    down = clamp(p.down ?? 0),
    air = clamp(p.air ?? 0),
    calm = (1 - down) * (1 - air);
  const swing = !!p.attack && down <= 0.3 && p.dying < 0;
  const k = swing ? blow(p.attack!.kind, p.attack!.s, p.attack!.wind) : { ...REST };
  for (const c in k) {
    const q = c as C;
    if (air && LEAPT[q] !== undefined) k[q] = mix(k[q], LEAPT[q]!, ease(air));
    if (down && BEATEN[q] !== undefined) k[q] = mix(k[q], BEATEN[q]!, ease(down));
  }
  // (it fades out into a blow and back in after it, and leaves his feet alone while he walks)
  const v = p.walk?.v ?? 0,
    walks = ease(clamp((Math.abs(v) - 0.05) / 0.35)) * calm,
    own = swing ? Math.max(1 - clamp(p.attack!.s / 0.15), clamp((p.attack!.s - p.attack!.wind - 0.5) / 0.5), 0.12) : 1;
  const { rx: r0, ry: r1, fx: f0, fy: f1 } = k;
  idle(k, p.dying >= 0 ? p.t - p.dying : p.t, own * (0.25 + 0.75 * calm) * Math.max(0.3, m), !!p.second);
  k.rx = mix(k.rx, r0, walks);
  k.ry = mix(k.ry, r1, walks);
  k.fx = mix(k.fx, f0, walks);
  k.fy = mix(k.fy, f1, walks);
  // ---- his walk: planted stilts, his hips over them, his loads left a little behind ----
  const go = walks * (swing ? own : 1);
  const step = 66,
    ph = ((p.walk?.d ?? 0) * REF) / (4 * step);
  if (go > 0) {
    const [rx, ry] = footfall(ph, step, 52),
      [fx, fy] = footfall(ph + 0.5, step, 52);
    k.rx += rx * go;
    k.ry += ry * go;
    k.fx += fx * go;
    k.fy += fy * go;
    k.hy += 9 * go * Math.cos(ph * Math.PI * 4);
    const roll = Math.sin(ph * Math.PI * 2) * go;
    k.chest += 0.06 * roll;
    k.coat += 0.09 * roll;
    k.uA += 0.12 * roll;
    k.uB -= 0.16 * roll;
    k.uC -= 0.1 * roll;
    k.uD += 0.22 * roll;
  }
  const trail = clamp(v / 3, -1, 1) * calm;
  k.chest += 0.1 * trail;
  // ---- a blow on him: head and chest snap back, then the arms, then the loads; the knees take it ----
  if (p.hitS >= 0 && p.hitS < 0.7 && p.dying < 0) {
    const jolt = (late: number) => {
      const s = p.hitS - late;
      return s < 0 ? 0 : Math.exp(-s / 0.13) * Math.cos(s * 15) * Math.max(0.4, m);
    };
    k.hx -= 16 * jolt(0);
    k.hy += 16 * jolt(0.02);
    k.chest -= 0.3 * jolt(0);
    k.head -= 0.55 * jolt(0.02);
    k.coat += 0.16 * jolt(0.05);
    k.uA += 0.34 * jolt(0.03);
    k.fA += 0.5 * jolt(0.06);
    k.wA += 0.34 * jolt(0.09);
    k.uB += 0.4 * jolt(0.04);
    k.fB += 0.5 * jolt(0.07);
    k.wB += 0.3 * jolt(0.1);
    k.uC -= 0.3 * jolt(0.03);
    k.fC -= 0.42 * jolt(0.06);
    k.wC -= 0.34 * jolt(0.09);
    k.uD -= 0.5 * jolt(0.03);
    k.fD -= 0.7 * jolt(0.06);
  }
  // ---- he comes down off a leap onto bent knees ----
  if ((p.landS ?? -1) >= 0 && p.landS! < 0.8) {
    const q = Math.exp(-p.landS! / 0.14) * Math.cos(p.landS! * 11);
    k.hy += 92 * q;
    k.uA -= 0.5 * q;
    k.uB += 0.4 * q;
    k.uC += 0.5 * q;
    k.uD += 0.4 * q;
    k.head += 0.3 * q;
  }
  // (a stilt springs on its landing, never through the floor)
  k.fy = Math.min(0, k.fy);
  k.ry = Math.min(0, k.ry);
  const out = hang(k, trail * -34 + (swing ? 0 : 14 * Math.sin(p.t * 1.9) * m));
  // (the coin turns over in his fingers; it is gone from them as he snatches)
  out.coin.wide = swing && p.attack!.kind === 'grab' ? 0 : Math.cos(p.t * 5) || 0.01;
  return p.dying >= 0 ? apart(out, p.dying) : out;
}

/** Hang him together: hips first, then what is on them, then his legs down to where his feet are. */
function hang(k: Keys<C>, bend: number): Record<Limb, Placed> {
  const turn: Record<keyof typeof HANG, number> = {
    spine: k.spine, chest: k.chest, head: k.head, motor: k.coat, thighF: 0, thighR: 0,
    upperA: k.uA, foreA: k.fA, wares: k.wA, upperB: k.uB, foreB: k.fB, coins: k.wB, upperC: k.uC, foreC: k.fC, holo: k.wC, upperD: k.uD, foreD: k.fD, claw: k.wD, coin: k.wD,
  }; // prettier-ignore
  // (his coat bunches up on the floor as he sinks)
  const out = { coat: { x: k.hx, y: k.hy, a: k.coat, bend, long: [Math.min(1, (2 - k.hy) / (COAT * Math.cos(k.coat - 0.33))), 1.24] } } as unknown as Record<Limb, Placed>;
  for (const n of Object.keys(HANG) as Array<keyof typeof HANG>) {
    const [up, x, y] = HANG[n],
      [px, py] = pointOf(out[up], x, y);
    out[n] = { x: px, y: py, a: turn[n] };
  }
  for (const q of ['F', 'R'] as const) {
    const ankle: P2 = q === 'F' ? [k.fx, k.fy - ANKLE] : [k.rx, k.ry - ANKLE],
      hip = out[`thigh${q}`];
    const leg = legTo([hip.x, hip.y], ankle, THIGH[q], SHIN[q], q === 'F' ? 1 : -1, q === 'F' ? k.out : 1);
    hip.a = leg.thigh;
    const [kx, ky] = pointOf(hip, THIGH[q][0], THIGH[q][1]),
      along = Math.atan2(SHIN[q][1], SHIN[q][0]);
    out[`shin${q}`] = { x: kx, y: ky, a: leg.shin, long: [leg.long, along] };
    // (flat on the floor, square to the stilt off it)
    out[`foot${q}`] = { x: ankle[0], y: ankle[1], a: (leg.shin + along - Math.PI / 2) * ease(-(q === 'F' ? k.fy : k.ry) / 60) };
  }
  return out;
}

/** When each limb lets go (s), and the way it flies (px a second), toppling once it is down: loads first, then the arms; his legs stand longest. */
const GOES: Partial<Record<Limb, readonly [at: number, vx: number, vy: number, spin: number, topple?: number]>> = {
  wares: [0, -150, -330, -2.6], holo: [0.04, 210, -380, 3.2], coins: [0.08, -190, -200, 2.2], coin: [0, 220, -420, 9], claw: [0.1, 260, -260, 5],
  foreA: [0.16, -210, -250, -5], foreC: [0.18, 170, -300, 6], foreB: [0.2, -230, -120, 4], foreD: [0.2, 230, -160, 5],
  head: [0.3, 90, -430, 7], upperA: [0.3, -170, -200, -4], upperC: [0.32, 130, -240, 5], upperB: [0.34, -160, -60, 4], upperD: [0.34, 180, -90, 4],
  chest: [0.46, 60, -170, 1.9], spine: [0.5, -30, -60, -2], motor: [0.62, 130, -60, 3], coat: [0.62, -40, 0, -0.5, -1.2],
  thighF: [0.68, 90, 0, 1.4], thighR: [0.68, -90, 0, -1.4], shinF: [0.7, 60, 0, 0, -1.35], shinR: [0.74, -70, 0, 0, 1.3], footF: [0.74, 20, 0, 0], footR: [0.74, -20, 0, 0],
}; // prettier-ignore
/** He comes apart at the joints, `d` seconds in. */
function apart(at: Record<Limb, Placed>, d: number): Record<Limb, Placed> {
  for (const n of ORDER) {
    const [when, vx, vy, spin, topple] = GOES[n]!;
    at[n] = loose(at[n], d - when, vx, vy, spin, LIMBS[BROKER.sheet].at[BROKER.art?.[n] ?? n].rim, topple);
  }
  return at;
}

/** Points on him that others need, off his feet: the middle of his chest plate; his claw's palm, his front stilt's
 *  foot, and each load (the light that gathers in a blow). */
export const brokerPoints = (at: Record<Limb, Placed>) => ({
  chest: pointOf(at.chest, 33, -25),
  claw: pointOf(at.claw, 30, 30),
  foot: [at.footF.x, at.footF.y] as P2,
  loads: [pointOf(at.holo, 0, -60), pointOf(at.wares, -76, -40), pointOf(at.coins, -52, -30)] as const,
});
