import type { Profile, ResistanceEffect } from '../../../contracts';
import { createGameSession, DataHub, testProfile, TuningRegistry } from '../../../core';
import { InputHub } from '../../../input';
import { POWER_DURATIONS, TYPICAL_SHAPE } from '../../../progression/powerProfile';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { OPPOSITE } from '../sim/souls';
import type { Segment, Stage } from '../sim/types';
import type { V8 } from '../sim/v8';

/** Time for a test of a few whole rides on a slow machine. */
export const LONG = 120_000;

/** A rider with hard efforts on record at the typical curve shape, so the personal ceiling binds on short reps. */
export function curveProfile(): Profile {
  const p = testProfile();
  const bests = Object.fromEntries(POWER_DURATIONS.map((d) => [String(d), { allTime: { w: Math.round(p.ftp * TYPICAL_SHAPE[d]), at: 0, gameId: 'test' }, recent: [] }]));
  return { ...p, power: { v: 1, bests, rides: 10, lastRideAt: 0 } };
}

export type Ride = {
  autopilot?: string; minutes?: 20 | 32 | 45; seed?: number; erg?: boolean; taps?: [number, string][];
  /** The rider has a power curve on record (else only an FTP). */
  curve?: boolean;
  /** Tunables set for this ride. */
  tuning?: Record<string, number>;
  /** Stop at this ride time, s (default the whole ride). */
  until?: number;
  /** What he has forged (sim/forge.ts ids). */
  forged?: string[];
  /** FTP he rides surges and sprints at (default: the ask). */
  push?: number;
  /** Ticks between looks (default every tick). */
  every?: number;
};

/** A ride that records every effect the sim sets on the trainer (per tick, before the mixer dedupes), with the snapshot. */
export function ride(o: Ride, each?: (s: State, sets: ResistanceEffect[]) => void) {
  let dataHub: DataHub | undefined;
  if (o.erg) {
    dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
  }
  const minutes = o.minutes ?? 20, every = o.every ?? 1;
  const tuning = new TuningRegistry({ profileId: 'test', storage: null });
  const s = createGameSession({
    game,
    profile: o.curve ? curveProfile() : testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: o.seed ?? 3,
    simOpts: { minutes, ...(o.autopilot ? { autopilot: o.autopilot } : {}), ...(o.taps ? { taps: o.taps } : {}), ...(o.forged ? { forged: o.forged } : {}) },
    tuningRegistry: tuning,
    ...(dataHub ? { dataHub } : {}),
  });
  // (a tunable takes a value only once the sim has declared it)
  for (const [k, v] of Object.entries(o.tuning ?? {})) tuning.set(k, v);
  if (o.push) {
    const hooks = s.sim.hooks!.bind(s.sim);
    s.sim.hooks = () => {
      const at = s.sim.snapshot() as State;
      return at.cue.push || at.seg.pace === 'sprint' ? { ...hooks(), powerFtp: o.push! } : hooks();
    };
  }
  const res = s.ctx.resistance;
  const set = res.set.bind(res);
  let sets: ResistanceEffect[] = [];
  res.set = (e: ResistanceEffect) => {
    sets.push(e);
    set(e);
  };
  for (let i = 0; i < (o.until ?? minutes * 60) * 30 && !s.sim.isOver(); i += every) {
    sets = [];
    s.step(every);
    each?.(s.sim.snapshot() as State, sets);
  }
  return s.finish();
}
/** The ride's own load effect among a tick's sets. */
export const last = (sets: ResistanceEffect[]) => sets.filter((e) => e.id === 'ripcord').at(-1);
/** What the sim hands v8 for a landed quartet opposed to the segment's Demand, two pips deep, at time `t`. */
export function opposedHand(core: V8, stage: Stage, seg: Segment, loadFtp: number) {
  const soul = OPPOSITE[core.demandOf(stage, stage.start + seg.at + 1)!];
  return (t: number) => ({
    t,
    at: { stage, sec: t - stage.start, seg, segSec: t - stage.start - seg.at },
    slots: [soul, soul, soul, soul],
    landed: [true, true, true, true],
    rank: 'Quartet',
    aspects: { [soul]: 2 },
    suspended: false,
    erg: false,
    ergCap: 1.5,
    loadFtp,
  });
}
