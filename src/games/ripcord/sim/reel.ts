import { makeRng } from '../../../core/rng';
import type { Soul } from './types';

// Slot reels (pure, sim-safe). A reroll draws its outcome from ctx.rng at press time, then the
// socket spins for a while before it counts: the strip, the stop time and the easing live here so
// the sim, the HUD and the audio agree on every rune that passes the payline.

export type ReelKind = 'roll' | 'jackpot';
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
  strip: Soul[];
  land: number;
  stake: Stake;
  /** The soul that completes the stake. */
  match?: Soul;
  /** Exponential decay of the spin (higher = a longer, slower crawl at the end). */
  decay: number;
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Runes that pass the payline for a spin of `durS` seconds. */
export const runesFor = (durS: number) => Math.max(6, Math.round(7 + 10 * durS));
/** Normal spins decay at 3.2; anticipation spins crawl longer at the end. */
export const decayFor = (stake: Stake) => (stake ? 4 : 3.2);

/** Position along the strip in runes (0 … land): fast at once, exponentially slower into the stop. */
export function reelPos(r: Pick<Reel, 'start' | 'stop' | 'land' | 'decay'>, t: number): number {
  const u = clamp01((t - r.start) / Math.max(1e-6, r.stop - r.start));
  const k = r.decay;
  return (r.land * (1 - Math.exp(-k * u))) / (1 - Math.exp(-k));
}

/** Speed along the strip in runes per second. */
export function reelSpeed(r: Pick<Reel, 'start' | 'stop' | 'land' | 'decay'>, t: number): number {
  const d = Math.max(1e-6, r.stop - r.start);
  if (t < r.start || t >= r.stop) return 0;
  const u = (t - r.start) / d;
  const k = r.decay;
  return (r.land * k * Math.exp(-k * u)) / (1 - Math.exp(-k)) / d;
}

/** Sim time at which the reel reaches position `p` (inverse of reelPos). */
export function timeAt(r: Pick<Reel, 'start' | 'stop' | 'land' | 'decay'>, p: number): number {
  const k = r.decay;
  const x = Math.min(0.999999, (p / r.land) * (1 - Math.exp(-k)));
  return r.start + (-Math.log(1 - x) / k) * (r.stop - r.start);
}

/** Times each rune of the strip settles on the payline (1 … land): one tick each, slowing down. */
export function passTimes(r: Pick<Reel, 'start' | 'stop' | 'land' | 'decay'>): number[] {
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
export function anticipation(others: readonly Soul[], discard: Soul, pool: readonly Soul[]): { stake: Stake; match?: Soul } {
  let best: Soul | undefined,
    n = 0;
  for (const s of others) {
    if (s === discard || !pool.includes(s)) continue;
    const c = others.filter((x) => x === s).length;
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
  from: Soul;
  target: Soul;
  land: number;
  pool: readonly Soul[];
  match?: Soul;
}): Soul[] {
  const rng = makeRng(0x5eed + o.id * 7919);
  const pool = o.pool.length ? o.pool : [o.target];
  const strip: Soul[] = new Array(o.land + 2);
  strip[0] = o.from;
  strip[o.land] = o.target;
  const fixed = new Map<number, Soul>([[o.land, o.target]]);
  const miss = o.match && o.match !== o.target;
  if (o.match && miss) {
    fixed.set(o.land - 1, o.match);
    fixed.set(o.land + 1, o.match);
  } else if (o.match && o.land >= 6) fixed.set(o.land - 4, o.match);
  for (const [i, s] of fixed) strip[i] = s;
  const avoid = new Set<Soul>();
  for (let i = 1; i < strip.length; i++) {
    if (fixed.has(i)) continue;
    avoid.clear();
    avoid.add(strip[i - 1]);
    const next = fixed.get(i + 1);
    if (next) avoid.add(next);
    // A hit must not tease with the matching soul right beside the stop.
    if (o.match && !miss && (i === o.land - 1 || i === o.land + 1)) avoid.add(o.match);
    const options = pool.filter((s) => !avoid.has(s));
    const from = options.length ? options : (['Wolf', 'Blood', 'Storm', 'Bell'] as Soul[]).filter((s) => !avoid.has(s));
    strip[i] = from[Math.floor(rng() * from.length)];
  }
  return strip;
}

/** The soul a reel shows at the payline (spinning: the nearest rune). */
export const showing = (r: Reel, t: number): Soul => r.strip[Math.min(r.land, Math.round(reelPos(r, t)))];
