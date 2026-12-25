import type { SessionRecord, SessionSample } from '../contracts';

/** Pure ride maths for achievements. Samples are 1 Hz. */

const G = 9.81, RHO = 1.2, CDA = 0.32, CRR = 0.005, BIKE_KG = 9;

/** Steady road speed (m/s) for `power` W on `gradePct`, bisected from P = v·m·g·(crr + grade) + ½ρCdA·v³. */
export function speedFor(power: number, gradePct: number, riderKg: number): number {
  const m = riderKg + BIKE_KG, slope = gradePct / 100;
  const f = (v: number) => v * m * G * (CRR + slope) + 0.5 * RHO * CDA * v * v * v - power;
  if (f(0.1) >= 0) return 0;      // too little power to roll (or flat and resting)
  let lo = 0.1, hi = 25;
  if (f(hi) < 0) return hi;       // steep descent: capped at 90 km/h
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (f(mid) < 0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/**
 * Totals that carry on where the last call for the same samples array stopped: the award check reads the whole ride
 * every 10 s, and a ride only ever appends. The additions and their order are those of a full count, so the result is
 * the same to the bit. Counts afresh when the array got shorter, its last counted sample changed, or `kg` did.
 * (An edit in place further back goes unseen: copy the array instead.)
 */
function running<T>(zero: () => T, add: (sum: T, s: SessionSample, kg: number) => void): (samples: readonly SessionSample[], kg?: number) => Readonly<T> {
  /** `said`: what the last counted sample read when it was counted. */
  const rides = new WeakMap<readonly SessionSample[], { n: number; kg: number; sum: T; last?: SessionSample; said?: SessionSample }>();
  return (samples, kg = 0) => {
    let r = rides.get(samples);
    if (r?.kg !== kg || r.last !== samples[r.n - 1] || edited(r.last, r.said)) rides.set(samples, r = { n: 0, kg, sum: zero() });
    if (r.n === samples.length) return r.sum;
    while (r.n < samples.length) add(r.sum, samples[r.n++], kg);
    r.last = samples[r.n - 1]; r.said = { ...r.last };
    return r.sum;
  };
}
const edited = (s: SessionSample | undefined, said: SessionSample | undefined): boolean =>
  s?.power !== said?.power || s?.cadence !== said?.cadence || s?.grade !== said?.grade || s?.mode !== said?.mode;

const distance = running(() => ({ m: 0, climb: 0 }), (sum, s, kg) => {
  const grade = s.mode === 'sim' && s.grade != null ? s.grade : 0;
  const v = speedFor(Math.max(0, s.power), grade, kg);
  sum.m += v;
  if (grade > 0) sum.climb += v * grade / 100;
});

/** Virtual distance (km) and climbing (m) for a ride: a flat road unless the trainer was in sim mode with a grade. */
export function virtualRide(samples: readonly SessionSample[], riderKg: number): { km: number; climbM: number } {
  const { m, climb } = distance(samples, riderKg);
  return { km: m / 1000, climbM: climb };
}

/** Best average power over any `windowS` consecutive samples (0 if the ride is shorter). */
export function peakAvg(samples: readonly SessionSample[], windowS: number): number {
  if (samples.length < windowS) return 0;
  let sum = 0, best = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i].power;
    if (i >= windowS) sum -= samples[i - windowS].power;
    if (i >= windowS - 1) best = Math.max(best, sum / windowS);
  }
  return best;
}

/** Longest run of consecutive samples meeting `pred`, in seconds. */
export function longestRun(samples: readonly SessionSample[], pred: (s: SessionSample) => boolean): number {
  let run = 0, best = 0;
  for (const s of samples) { run = pred(s) ? run + 1 : 0; if (run > best) best = run; }
  return best;
}

/** Over pedalling samples only: how many, their power, and the 30 s rolling average to the fourth (`last30` is a ring). */
const pedalling = running(() => ({ n: 0, power: 0, roll: 0, acc4: 0, last30: new Array<number>(30).fill(0) }), (sum, s) => {
  if (!(s.cadence > 20)) return;
  const i = sum.n++, at = i % 30;
  sum.power += s.power;
  sum.roll += s.power;
  if (i >= 30) sum.roll -= sum.last30[at];
  sum.last30[at] = s.power;
  if (i >= 29) sum.acc4 += (sum.roll / 30) ** 4;
});

export const activeSeconds = (r: Readonly<SessionRecord>): number => pedalling(r.samples).n;

/** Variability index (normalized power / average power) over pedalling samples; 0 if too short to judge. */
export function variabilityIndex(samples: readonly SessionSample[]): number {
  const { n, power, acc4 } = pedalling(samples);
  if (n < 60) return 0;
  const avg = power / n;
  if (avg <= 0) return 0;
  return (acc4 / (n - 29)) ** 0.25 / avg;
}

/** Days since 1970-01-01 in the rider's local calendar. */
export function localDay(ms: number): number {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}
export const localHour = (ms: number): number => new Date(ms).getHours();
/** 0 = Sunday … 6 = Saturday (day 0, 1970-01-01, was a Thursday). */
export const weekday = (day: number): number => (((day + 4) % 7) + 7) % 7;
/** Monday-based week number. */
export const weekOf = (day: number): number => Math.floor((day + 3) / 7);

/** Consecutive weeks with a ride, ending at the week of the latest ride day. */
export function weekStreak(days: readonly number[]): number {
  if (!days.length) return 0;
  const weeks = new Set(days.map(weekOf));
  let w = weekOf(days[days.length - 1]), n = 0;
  while (weeks.has(w)) { n++; w--; }
  return n;
}

/** Add `day` to a sorted unique day list, keeping the most recent 120. */
export function addDay(days: readonly number[] | undefined, day: number): number[] {
  const s = new Set(days ?? []); s.add(day);
  return [...s].sort((a, b) => a - b).slice(-120);
}

export const popcount = (n: number): number => { let c = 0; for (let x = n >>> 0; x; x &= x - 1) c++; return c; };
