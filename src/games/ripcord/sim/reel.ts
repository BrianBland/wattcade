import { makeRng } from '../../../core/rng';
import { parentsOf } from './souls';
import type { Rune, Soul } from './types';

// Slot reels (pure, sim-safe). A reroll draws its outcome from ctx.rng at press time, then the
// socket spins for a while before it counts: the strip, the stop time and the easing live here so
// the sim, the HUD and the audio agree on every rune that passes the payline.

export type ReelKind = 'roll' | 'jackpot' | 'free';
/** Slot anticipation: 0 none, 3 the reel can complete a triple, 4 a quartet. */
export type Stake = 0 | 3 | 4;
export type Reel = {
  id: number;
  /** Socket index (Y, Z, A, B). */
  index: number;
  kind: ReelKind;
  start: number;
  /** Sim time the reel lands on `strip[land]` and the socket counts again. */
  stop: number;
  /** `strip[0]` is the soul it left, `strip[land]` the outcome, `strip[land + 1]` peeks in the bounce. */
  strip: Rune[];
  land: number;
  stake: Stake;
  /** The soul that completes the stake. */
  match?: Soul;
  /** v4: landing here burns out with the opposite soul held in socket `with` (both respin free). */
  burn?: { with: number };
  /** v4: landing here fuses with a neighbour into `into`; socket `freed` spins again for free. */
  fuse?: { into: import('./types').Compound; freed: number };
  /** @deprecated Legacy shape number (older renderers); the spin's shape follows `stake`. */
  decay: number;
};

/**
 * The crawl by stake: seconds, the speed it starts at and the speed it lands at (runes/s). The last
 * runes pass slowly enough to read one by one; a reel that can complete a triple or a quartet crawls
 * longest and slowest (about a second, its last rune taking close to half a second). Capped at
 * `CRAWL_SHARE` of the spin, so a short spin still blurs.
 */
const CRAWL: Record<Stake, { c: number; vc: number; ve: number }> = {
  0: { c: 0.24, vc: 9, ve: 2.8 },
  3: { c: 0.88, vc: 7, ve: 1.5 },
  4: { c: 1.05, vc: 6.5, ve: 1.25 },
};
const CRAWL_SHARE = 0.6;
/** A plain spin keeps at least this share of its time at top speed, so a reroll reads as a spin, not a flip. */
const CRUISE_SHARE = 0.3;
/**
 * Runes per second at full speed. Slow enough that every rune stays a smeared rune shape at 30 fps
 * (about half a rune of travel per frame) instead of melting into colour bars, fast enough to blur.
 */
const V_BLUR = 16;
/** The kick: the strip eases back this far (runes), then whips down from there, like a pulled lever. */
const KICK = 0.32;

type Timing = Pick<Reel, 'start' | 'stop' | 'land'> & { stake?: Stake };
type Shape = { d: number; k: number; r: number; q: number; c: number; vc: number; ve: number; cruise: number; v0: number; vm: number; norm: number };

/**
 * The spin's speed profile, in seconds from the press: a kick back (k), a ramp to the blur (r), the
 * blur, a brake to the crawl (q) and a linear crawl into the stop (c). `vm` is solved so the strip
 * lands exactly on `land`; `norm` absorbs any rounding.
 */
function shapeOf(d: number, stake: Stake, land: number | null): Shape {
  d = Math.max(1e-3, d);
  const { vc, ve, c: crawl } = CRAWL[stake] ?? CRAWL[0];
  // The kick lasts 4–5 frames at 30 fps (never under 4, even on a short jackpot spin), then the strip
  // whips straight to top speed (r: under a frame) and holds it; the brake from the blur into the
  // crawl is a drum losing speed, not a cut. A plain spin's crawl gives way so the blur keeps at least
  // `CRUISE_SHARE` of the spin; a tease keeps its whole crawl.
  const k = Math.min(0.16, Math.max(0.135, 0.18 * d), 0.35 * d),
    r = Math.min(0.03, 0.05 * d),
    q = Math.min(stake ? 0.16 : 0.1, 0.15 * d);
  const c = Math.max(0, Math.min(crawl, CRAWL_SHARE * d, stake ? Infinity : d - k - r - q - CRUISE_SHARE * d));
  const cruise = Math.max(0, d - k - r - q - c);
  // The ramp starts from rest at the bottom of the kick (-KICK), so v0 is 0.
  const v0 = 0;
  const fixed = -KICK + (q * vc) / 2 + (c * (vc + ve)) / 2;
  const per = r / 2 + cruise + q / 2;
  const vm = land === null ? V_BLUR : Math.max(vc, (land - fixed) / Math.max(1e-6, per));
  const total = fixed + vm * per;
  return { d, k, r, q, c, vc, ve, cruise, v0, vm, norm: land === null || total <= 0 ? 1 : land / total };
}

/** Distance (runes, before `norm`) and speed `x` seconds into the spin. */
function along(s: Shape, x: number): [number, number] {
  if (x <= 0) return [0, 0];
  // The kick: the strip eases back KICK runes over the whole of k (every frame of it reads as the
  // lever drawing back), then lets go from the bottom of it straight into the blur.
  if (x < s.k) return [-KICK * Math.sin((Math.PI * x) / (2 * s.k)), (-KICK * Math.PI * Math.cos((Math.PI * x) / (2 * s.k))) / (2 * s.k)];
  let p = -KICK;
  x -= s.k;
  if (x < s.r) return [p + s.v0 * x + ((s.vm - s.v0) * x * x) / (2 * s.r), s.v0 + ((s.vm - s.v0) * x) / s.r];
  p += (s.r * (s.v0 + s.vm)) / 2;
  x -= s.r;
  if (x < s.cruise) return [p + s.vm * x, s.vm];
  p += s.vm * s.cruise;
  x -= s.cruise;
  if (x < s.q) return [p + s.vm * x + ((s.vc - s.vm) * x * x) / (2 * s.q), s.vm + ((s.vc - s.vm) * x) / s.q];
  p += (s.q * (s.vm + s.vc)) / 2;
  x -= s.q;
  const y = Math.min(x, s.c);
  return [p + s.vc * y + ((s.ve - s.vc) * y * y) / (2 * Math.max(1e-6, s.c)), x >= s.c ? 0 : s.vc + ((s.ve - s.vc) * y) / s.c];
}

/** Runes that pass the payline for a spin of `durS` seconds: as many as the blur covers. */
export function runesFor(durS: number, stake: Stake = 0): number {
  const s = shapeOf(durS, stake, null);
  return Math.max(6, Math.round(along(s, s.d)[0]));
}
/** @deprecated The spin's shape now comes from its stake (CRAWL); kept so older renderers still read a number. */
export const decayFor = (stake: Stake) => (stake ? 4 : 3.2);

/**
 * Position along the strip in runes (0 … land): a kick back, the blur, then a brake into a crawl the
 * eye can follow, the last runes ticking past one by one. Exact at the stop.
 */
export function reelPos(r: Timing, t: number): number {
  if (t >= r.stop) return r.land;
  if (t <= r.start) return 0; // a free respin waiting for its burn or merge shows the old rune, still
  const s = shapeOf(r.stop - r.start, r.stake ?? 0, r.land);
  return along(s, t - r.start)[0] * s.norm;
}

/** Speed along the strip in runes per second (negative during the kick). */
export function reelSpeed(r: Timing, t: number): number {
  if (t < r.start || t >= r.stop) return 0;
  const s = shapeOf(r.stop - r.start, r.stake ?? 0, r.land);
  return along(s, t - r.start)[1] * s.norm;
}

/** Sim time the reel starts braking out of the blur (the crawl follows): the deciding reel's tease opens here. */
export function brakeAt(r: Timing): number {
  const s = shapeOf(r.stop - r.start, r.stake ?? 0, r.land);
  return r.start + s.k + s.r + s.cruise;
}

/** Sim time at which the reel reaches position `p` (0 < p ≤ land) after the kick. */
export function timeAt(r: Timing, p: number): number {
  const s = shapeOf(r.stop - r.start, r.stake ?? 0, r.land);
  let lo = s.k,
    hi = s.d;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (along(s, mid)[0] * s.norm < p) lo = mid;
    else hi = mid;
  }
  return r.start + (lo + hi) / 2;
}

/** Times each rune of the strip settles on the payline (1 … land): one tick each, slowing down. */
export function passTimes(r: Timing): number[] {
  const out: number[] = [];
  for (let p = 1; p < r.land; p++) out.push(timeAt(r, p));
  out.push(r.stop);
  return out;
}

/**
 * Anticipation for socket `index`: `others` holds what every other socket will show when this reel
 * stops. With three other sockets a pair is always one rune away, so only a triple or a quartet in
 * play counts. The discard can never come back, so a set built on it is no tease.
 */
export function anticipation(others: readonly Rune[], discard: Rune, pool: readonly Soul[]): { stake: Stake; match?: Soul } {
  let best: Soul | undefined,
    n = 0;
  const souls = others.flatMap(parentsOf);
  for (const s of souls) {
    if (s === discard || !pool.includes(s)) continue;
    const c = souls.filter((x) => x === s).length;
    if (c > n) {
      n = c;
      best = s;
    }
  }
  if (!best || n < 2) return { stake: 0 };
  return { stake: n >= 3 ? 4 : 3, match: best };
}

/**
 * The strip a reel shows. Visual only: it comes from its own rng (seeded by the reel id), so the
 * sim's stream is the outcome draw alone. No two neighbours repeat, so every pass reads. With a
 * stake, a miss parks the matching soul just before the stop and just past it (it peeks in the
 * bounce); a hit lets it fly by once a few runes early.
 */
export function stripFor(o: {
  id: number;
  from: Rune;
  target: Rune;
  land: number;
  pool: readonly Soul[];
  match?: Soul;
}): Rune[] {
  const rng = makeRng(0x5eed + o.id * 7919);
  const pool: readonly Rune[] = o.pool.length ? o.pool : [o.target];
  const strip: Rune[] = new Array(o.land + 2);
  strip[0] = o.from;
  strip[o.land] = o.target;
  const fixed = new Map<number, Rune>([[o.land, o.target]]);
  const miss = o.match && o.match !== o.target;
  if (o.match && miss) {
    fixed.set(o.land - 1, o.match);
    fixed.set(o.land + 1, o.match);
  } else if (o.match && o.land >= 6) fixed.set(o.land - 4, o.match);
  for (const [i, s] of fixed) strip[i] = s;
  const avoid = new Set<Rune>();
  for (let i = 1; i < strip.length; i++) {
    if (fixed.has(i)) continue;
    avoid.clear();
    avoid.add(strip[i - 1]);
    const next = fixed.get(i + 1);
    if (next) avoid.add(next);
    // A hit must not tease with the matching soul right beside the stop.
    if (o.match && !miss && (i === o.land - 1 || i === o.land + 1)) avoid.add(o.match);
    const options = pool.filter((s) => !avoid.has(s));
    const from = options.length ? options : (['Maw', 'Blood', 'Volt', 'Siren'] as Rune[]).filter((s) => !avoid.has(s));
    strip[i] = from[Math.floor(rng() * from.length)];
  }
  return strip;
}

/** The soul a reel shows at the payline (spinning: the nearest rune). */
export const showing = (r: Reel, t: number): Rune => r.strip[Math.min(r.land, Math.round(reelPos(r, t)))];
