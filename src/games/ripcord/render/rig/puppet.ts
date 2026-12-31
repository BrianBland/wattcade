// RIPCORD Bestiary: what every boss hung from limbs (limbs.ts) shares, whatever its shape: how a blow, a hit, a leap, a
// walk and a beating weigh on it, the small motions it makes between blows, and how it comes apart. Each boss's own file
// has its skeleton and its poses (broker.ts, foreman.ts, kennelmaster.ts, queen.ts, temple.ts). Pure pose maths.
import { hash } from '../art';
import { LIMBS } from './foeArt';
import { clamp, ease, legTo, loose, mix, pointOf, type Hang, type Keys, type P2, type Placed, type Rig } from './limbs';

export type BodyIn = {
  /** Show clock (s). */
  t: number;
  attack?: { kind: string; s: number; wind: number };
  /** Seconds since a blow landed on it, and since it landed from a leap (-1: not lately). */
  hitS: number;
  landS?: number;
  /** 0..1 beaten down, and 0..1 off the ground. */
  down?: number;
  air?: number;
  /** How high that is (own units): what does not leap with it stays on the floor. */
  rise?: number;
  /** How far ahead of it the wall is (own units): as far as a whip can lie. */
  ahead?: number;
  /** Its walk: how far it has come (own units, the way it faces) and how fast (units a second). */
  walk?: { d: number; v: number };
  /** The last plates: it is shaky. */
  second?: boolean;
  /** It is on its way out of the fight, on its feet. */
  leave?: 'limp' | 'strideOff';
  /** Seconds since it fell apart (-1: alive), and how much it may move (reduced motion). */
  dying: number;
  motion?: number;
};
/** How much of each thing it is doing now, 0..1: `calm` (on its feet), `own` (its own small motions: they fade out into a
 *  blow and back in after it), `walks`, `go` (its walk under a blow); `swing`: it is in a blow; `m`: how much it may
 *  move; `trail`: what hangs from it is left behind (-1..1 with its speed). */
export type Doing = { m: number; down: number; air: number; calm: number; swing: boolean; own: number; walks: number; go: number; v: number; trail: number };
export function doing(p: BodyIn): Doing {
  const down = clamp(p.down ?? 0),
    air = clamp(p.air ?? 0),
    calm = (1 - down) * (1 - air),
    swing = !!p.attack && down <= 0.3 && p.dying < 0;
  const v = p.walk?.v ?? 0,
    walks = ease(clamp((Math.abs(v) - 0.05) / 0.35)) * calm,
    own = swing ? Math.max(1 - clamp(p.attack!.s / 0.15), clamp((p.attack!.s - p.attack!.wind - 0.5) / 0.5), 0.12) : 1;
  return { m: p.motion ?? 1, down, air, calm, swing, own, walks, go: walks * (swing ? own : 1), v, trail: clamp(v / 3, -1, 1) * calm };
}
/** The clock and the size of its own small motions. */
export const idling = (p: BodyIn, is: Doing): [t: number, m: number] => [(p.dying >= 0 ? p.t - p.dying : p.t) * (p.second ? 1.4 : 1), is.own * (0.25 + 0.75 * is.calm) * Math.max(0.3, is.m)];
/** A pose part of the way into another one. */
export function toward<C extends string>(k: Keys<C>, to: Partial<Keys<C>>, by: number): Keys<C> {
  if (by > 0) for (const c in to) k[c] = mix(k[c], to[c]!, ease(by));
  return k;
}

/** A quick reach and a slower return, once every `every` seconds from `at`: 0..1. */
export function dart(t: number, every: number, at: number, len: number): number {
  const k = ((((t + at) % every) + every) % every) / len;
  return k >= 1 ? 0 : k < 0.3 ? ease(k / 0.3) : 1 - ease((k - 0.3) / 0.7);
}
/** A head that ticks from one thing to the next and holds there: -0.45..0.55. */
export function ticks(t: number, every: number, seed = 3.7): number {
  const n = Math.floor(t / every),
    at = (i: number) => hash(i * seed) - 0.45;
  return mix(at(n - 1), at(n), ease((t / every - n) / 0.16));
}
/** A blow on it, `late` seconds after it landed: 1 thrown back, ringing out. Null when none is ringing. */
export function jolt(p: BodyIn): ((late: number) => number) | null {
  if (p.hitS < 0 || p.hitS >= 0.7 || p.dying >= 0) return null;
  const m = Math.max(0.4, p.motion ?? 1);
  return (late) => {
    const s = p.hitS - late;
    return s < 0 ? 0 : Math.exp(-s / 0.13) * Math.cos(s * 15) * m;
  };
}
/** It comes down off a leap: 1 sunk onto its knees, ringing out; 0 long after. */
export const landing = (p: BodyIn): number => ((p.landS ?? -1) >= 0 && p.landS! < 0.8 ? Math.exp(-p.landS! / 0.14) * Math.cos(p.landS! * 11) : 0);

/** Hang limbs on what they hang from, each turned its own way (`from` must already be placed, or stand earlier in the table). */
export function hangOn<L extends string>(out: Record<L, Placed>, table: Partial<Record<L, Hang<L>>>, turn: Partial<Record<L, number>>): void {
  for (const n in table) {
    const [up, x, y] = table[n]!,
      [px, py] = pointOf(out[up], x, y);
    out[n] = { x: px, y: py, a: turn[n] ?? 0 };
  }
}
/** Two bones as painted, joint to joint. */
export type Bones = readonly [upper: P2, lower: P2];
/** Bend an arm or a leg, its first bone already hung, to put its end at `to` (`knee`, `out`: legTo). Returns how far its
 *  second bone is turned from hanging straight down. */
export function reach<L extends string>(out: Record<L, Placed>, upper: L, lower: L, to: P2, bones: Bones, knee: 1 | -1, drawn = 1): number {
  const hip = out[upper],
    leg = legTo([hip.x, hip.y], to, bones[0], bones[1], knee, drawn);
  hip.a = leg.thigh;
  const [x, y] = pointOf(hip, bones[0][0], bones[0][1]),
    along = Math.atan2(bones[1][1], bones[1][0]);
  out[lower] = { x, y, a: leg.shin, long: [leg.long, along] };
  const down = leg.shin + along - Math.PI / 2;
  return Math.atan2(Math.sin(down), Math.cos(down));
}

/** When each limb lets go (s), the way it flies (px a second), and how it topples once it is down. */
export type Goes<L extends string> = Record<L, readonly [at: number, vx: number, vy: number, spin: number, topple?: number]>;
/** It comes apart at the joints, `d` seconds in. */
export function apart<L extends string>(rig: Rig<L>, at: Record<L, Placed>, goes: Goes<L>, d: number): Record<L, Placed> {
  for (const n of rig.order) {
    const [when, vx, vy, spin, topple] = goes[n];
    at[n] = loose(at[n], d - when, vx, vy, spin, LIMBS[rig.sheet].at[at[n].art ?? rig.art?.[n] ?? n].rim, topple);
  }
  return at;
}
