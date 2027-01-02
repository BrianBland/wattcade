import type { Num } from './types';

// Overkill: on a surge or a sprint the plan asks for one thing, and anything he puts on top of it is paid. Judged
// against the rider himself: three marks at shares of his own best for that long (progression/powerProfile.ts; a typical
// curve at his FTP until he has one). ERG holds the watts, so there it is rpm over the cue. Pure: no ctx, no DOM, and
// nothing here reaches the trainer.

export type OverkillTier = 0 | 1 | 2 | 3;
export const TIER_NAMES = ['', 'Overkill', 'Massacre', 'Godslayer'] as const;
/** snapshot.overkill while an effort runs: his average so far, and the marks it is read against (watts, or rpm in ERG). */
export type OverkillView = { now: number; marks: readonly [number, number, number]; tier: OverkillTier; unit: 'W' | 'rpm'; live: boolean };
export type OverkillEnd = { tier: OverkillTier; avg: number; best: boolean; unit: 'W' | 'rpm'; surge: boolean };
type Tick = {
  dt: number;
  /** A surge, or a sprint's go: an effort that can be overdone. Its key changes with every effort. */
  key: string;
  surge: boolean;
  /** Seconds into it, and how long it is. */
  sec: number;
  len: number;
  moving: boolean;
  erg: boolean;
  watts: number;
  askW: number;
  rpm: number;
  cueRpm: number;
};

/** `bestW(s)`: the rider's best mean power for `s` seconds. */
export function createOverkill(num: Num, bestW: (s: number) => number) {
  const shares = [
    num('overkillShare1', 0.66, 0.3, 1, 0.01, 'Overkill: this share of your own best for the effort’s length'),
    num('overkillShare2', 0.78, 0.3, 1.1, 0.01, 'Massacre: this share of your own best'),
    num('overkillShare3', 0.9, 0.3, 1.3, 0.01, 'Godslayer: this share of your own best'),
  ];
  const over = num('overkillOverAsk', 0.08, 0, 0.5, 0.01, 'the first mark is never closer to the ask than this; each later one is this much past the last'),
    rpms = num('overkillErgRpm', 6, 2, 15, 1, 'ERG: rpm over the cue per mark'),
    lagS = num('overkillLagS', 3, 0, 6, 0.5, 'the first seconds of an effort do not count (power meters lag)');
  let key = '',
    run: (Omit<Tick, 'dt'> & { sum: number; s: number; marks: [number, number, number] }) | null = null;
  const marksOf = (i: Tick): [number, number, number] => {
    if (i.erg) return [1, 2, 3].map((n) => i.cueRpm + n * rpms()) as [number, number, number];
    const best = bestW(i.len);
    let floor = i.askW;
    return shares.map((s) => (floor = Math.max(floor * (1 + over()), s() * best))).map(Math.round) as [number, number, number];
  };
  const tierOf = (avg: number, m: readonly number[]) => m.filter((x) => avg >= x - 1e-9).length as OverkillTier;
  const avg = () => (run && run.s > 0 ? run.sum / run.s : 0);
  function end(): OverkillEnd | null {
    if (!run) return null;
    const a = avg(),
      tier = run.s >= Math.max(3, (run.len - lagS()) * 0.6) ? tierOf(a, run.marks) : 0;
    const out: OverkillEnd = { tier, avg: Math.round(a), best: tier > 0 && !run.erg && a > bestW(run.len), unit: run.erg ? 'rpm' : 'W', surge: run.surge };
    run = null;
    return out;
  }
  return {
    /** One tick. Returns the effort that just ended, if one did. */
    tick(i: Tick): OverkillEnd | null {
      let done: OverkillEnd | null = null;
      if (i.key !== key) {
        done = end();
        key = i.key;
        if (key) run = { ...i, sum: 0, s: 0, marks: marksOf(i) };
      }
      if (run && i.key && i.sec >= lagS() && i.moving) {
        run.sum += (i.erg ? i.rpm : i.watts) * i.dt;
        run.s += i.dt;
      }
      return done;
    },
    end,
    view(): OverkillView | null {
      if (!run) return null;
      const now = Math.round(avg());
      return { now, marks: run.marks, tier: run.s > 0 ? tierOf(avg(), run.marks) : 0, unit: run.erg ? 'rpm' : 'W', live: run.s > 0 };
    },
  };
}
export type OverkillMeter = ReturnType<typeof createOverkill>;
