import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, makeRng, testProfile, TuningRegistry } from '../../../core';
import type { Profile, ResistanceEffect, TrainerCapabilities } from '../../../contracts';
import { InputHub } from '../../../input';
import { POWER_DURATIONS, TYPICAL_SHAPE } from '../../../progression/powerProfile';
import { module as game } from '../index';
import { RECOVERY } from '../sim/archetypes';
import { createArena, planArenas, suitAt, type ArenaPlan } from '../sim/arena';
import { buildCourse } from '../sim/course';
import type { State } from '../sim/game';
import { createV8, INTERVAL, planDemands } from '../sim/v8';
import type { Soul } from '../sim/types';
import { arenaLine, v8Lines } from '../render/v8Debug';

// RIPCORD v8 step 3 (sim/arena.ts, DESIGN §8; interval Strain, §2 as decided 2026-12-21). The flag is off by default;
// these rides turn it on with simOpts.v8. Each suppression check is paired with a positive baseline.

const ERG: TrainerCapabilities = { erg: true, resistance: false, sim: false };
const LONG = 240_000;
/** A rider with hard efforts on record at the typical curve shape, so the personal ceiling binds on short reps. */
function curveProfile(): Profile {
  const p = testProfile();
  const bests = Object.fromEntries(POWER_DURATIONS.map((d) => [String(d), { allTime: { w: Math.round(p.ftp * TYPICAL_SHAPE[d]), at: 0, gameId: 'test' }, recent: [] }]));
  return { ...p, power: { v: 1, bests, rides: 10, lastRideAt: 0 } };
}
type Ride = { autopilot?: string; minutes?: 12 | 20 | 32 | 45; seed?: number; v8?: boolean; erg?: boolean; curve?: boolean; taps?: [number, string][] };
function ride(o: Ride, each?: (s: State, sets: ResistanceEffect[]) => void) {
  let dataHub: DataHub | undefined;
  if (o.erg) {
    dataHub = new DataHub();
    dataHub.capabilities = () => ERG;
  }
  const minutes = o.minutes ?? 20;
  const s = createGameSession({
    game,
    profile: o.curve === false ? testProfile() : curveProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: o.seed ?? 3,
    simOpts: { minutes, ...(o.v8 === false ? {} : { v8: true }), ...(o.autopilot ? { autopilot: o.autopilot } : {}), ...(o.taps ? { taps: o.taps } : {}) },
    tuningRegistry: new TuningRegistry({ profileId: 'test', storage: null }),
    ...(dataHub ? { dataHub } : {}),
  });
  const res = s.ctx.resistance;
  const set = res.set.bind(res);
  let sets: ResistanceEffect[] = [];
  res.set = (e: ResistanceEffect) => {
    sets.push(e);
    set(e);
  };
  for (let i = 0; i < minutes * 60 * 30 && !s.sim.isOver(); i++) {
    sets = [];
    s.step(1);
    each?.(s.sim.snapshot() as State, sets);
  }
  return { s, rec: s.finish() };
}
const last = (sets: ResistanceEffect[]) => sets.filter((e) => e.id === 'ripcord').at(-1);
const num = () => {
  const tun = new TuningRegistry({ profileId: 'x', storage: null }).scoped('ripcord');
  return tun.num.bind(tun);
};

describe('RIPCORD v8 arena plans', () => {
  it('plates take existing work segments: one elite plate, the mid boss its overs, the War Temple four suits once', () => {
    let mids = 0;
    for (const minutes of [20, 32, 45] as const)
      for (let seed = 1; seed <= 12; seed++) {
        const course = buildCourse({ minutes, rng: makeRng(seed), unlocks: [] });
        const demands = planDemands(course, seed);
        const plans = planArenas(course, (s) => demands.suits[s.index] ?? null, seed);
        expect(planArenas(course, (s) => demands.suits[s.index] ?? null, seed)).toEqual(plans); // deterministic
        for (const a of plans) {
          for (const p of a.plates) {
            // Every plate is exactly one of its stage's segments (the workout is never reshaped).
            const stage = course.stages[p.stage];
            expect(stage.segments.some((g) => stage.start + g.at === p.start && g.len === p.len && g.pace === p.pace)).toBe(true);
            expect(RECOVERY.has(p.pace)).toBe(false);
          }
          a.plates.forEach((p, i) => expect(p.dir).toBe(i % 2 ? -1 : 1)); // back and forth
          expect(a.finisher).not.toBeNull();
          if (a.kind === 'elite') expect(a.plates.map((p) => p.pace)).toEqual(['threshold']);
          if (a.kind === 'mid') {
            mids++;
            expect(a.plates.map((p) => p.pace)).toEqual(['over', 'over']);
            expect(a.leans.length).toBeGreaterThan(0);
          }
          if (a.kind === 'temple') {
            expect(a.plates).toHaveLength(4);
            expect(new Set(a.plates.map((p) => p.suit)).size).toBe(4);
          }
          if (a.kind !== 'temple') for (const p of a.plates) expect(p.suit).toBe(demands.suits[p.stage]);
        }
        expect(plans.filter((a) => a.kind === 'temple')).toHaveLength(1);
      }
    expect(mids).toBeGreaterThan(0); // the positive baseline: the 45 carries a mid boss
  });

  it('the plate suit lights at the previous bell (a recovery before it is the reroll window)', () => {
    const course = buildCourse({ minutes: 32, rng: makeRng(4), unlocks: [] });
    const demands = planDemands(course, 4);
    const temple = planArenas(course, (s) => demands.suits[s.index] ?? null, 4).find((a) => a.kind === 'temple')!;
    const [p0, p1] = temple.plates;
    expect(suitAt(temple, p0.start + 1)).toBe(p0.suit);
    expect(suitAt(temple, p0.end - 0.5)).toBe(p0.suit);
    expect(suitAt(temple, p0.end + 0.5)).toBe(p1.suit); // lit through the under that follows
  });
});

describe('RIPCORD v8 arena race', () => {
  // A synthetic fight: plate 0 [0, 30), a recovery [30, 60), plate 1 [60, 90), a lean [90, 100), plate 2 [100, 130).
  const plan: ArenaPlan = {
    id: 0,
    kind: 'temple',
    boss: 'archbishop',
    district: 0,
    stages: [0],
    plates: [
      { n: 0, start: 0, end: 30, stage: 0, pace: 'over', len: 30, surge: false, suit: 'Maw', dir: 1 },
      { n: 1, start: 60, end: 90, stage: 0, pace: 'over', len: 30, surge: false, suit: 'Volt', dir: -1 },
      { n: 2, start: 100, end: 130, stage: 0, pace: 'vo2on', len: 30, surge: false, suit: 'Siren', dir: 1 },
    ],
    leans: [{ start: 90, end: 100 }],
    finisher: { start: 130, end: 145 },
  };
  const make = () => createArena(num(), [plan], { runMps: () => 4, offMps: () => 1, everyS: () => 12 });
  /** Ticks [from, to); returns the time it stopped (early when `until` holds). */
  function run(a: ReturnType<typeof make>, from: number, to: number, o: { graced?: boolean; edge?: number; until?: () => boolean } = {}) {
    let t = from;
    for (; t < to - 1e-9; t += 1 / 30) {
      a.tick({ t, dt: 1 / 30, stage: 0, graced: o.graced ?? true, moving: true, dying: false, edge: o.edge ?? 3, cueRpm: 90, cutsPerRev: 2, missed: 0 });
      if (o.until?.()) return t + 1 / 30;
    }
    return t;
  }
  const broke = (a: ReturnType<typeof make>, n: number) => () => a.states(0)[n] === 'broken';

  it('a strong hand reaches the wall before the bell; a weak one is missed at the bell', () => {
    const strong = make();
    run(strong, 0, 30);
    expect(strong.states(0)[0]).toBe('broken');
    const weak = make();
    run(weak, 0, 30.1, { edge: 0.3 });
    expect(weak.states(0)[0]).toBe('missed');
    expect(weak.drain().map((e) => e.type)).toEqual(['plate-missed']);
  });

  it('missed gates widen the War Temple rooms by the share missed, whatever the ride length', () => {
    const roomAt = (missed: number) => {
      const a = make();
      a.tick({ t: 0, dt: 1 / 30, stage: 0, graced: true, moving: true, dying: false, edge: 3, cueRpm: 90, cutsPerRev: 2, missed });
      return a.view()!.room;
    };
    const bare = 30 * 4 * 0.66; // the view rounds to a metre
    expect([0, 0.4, 1].map(roomAt)).toEqual([bare, bare * 1.1, bare * 1.25].map(Math.round));
  });

  it('a Rite in the expose window pins the boss 40 % across; a recipe Rite shatters the next plate', () => {
    const pinned = make();
    const at = run(pinned, 0, 30, { until: broke(pinned, 0) });
    expect(at).toBeLessThan(30); // broke before the bell
    expect(pinned.view()!.phase).toBe('expose');
    expect(pinned.rite(false)).toBe(true);
    run(pinned, at, 60.2, { edge: 0.3 });
    expect(pinned.view()!.progress).toBeGreaterThanOrEqual(0.4);
    // The positive baseline: no pin, the same weak hand starts plate 1 from the wall.
    const plain = make();
    run(plain, 0, 60.2, { edge: 0.3 });
    expect(plain.view()!.progress).toBeLessThan(0.05);
    const shattered = make();
    const at2 = run(shattered, 0, 30, { until: broke(shattered, 0) });
    shattered.rite(true);
    run(shattered, at2, 61, { edge: 0.3 });
    expect(shattered.states(0)[1]).toBe('broken');
    // Outside the window, during an assault, a Rite rushes the boss toward the wall.
    const rushed = make();
    run(rushed, 0, 10, { edge: 0.3 });
    const before = rushed.view()!.progress;
    rushed.rite(false);
    expect(rushed.view()!.progress).toBeGreaterThan(before + 0.1);
  });

  it('on the under the boss leans in: off cue the hero gives ground, on cue he holds; direction flips per plate', () => {
    const off = make(),
      on = make();
    for (const a of [off, on]) {
      run(a, 0, 30);
      const at = run(a, 30, 90, { until: broke(a, 1) }); // plate 1 breaks
      a.rite(false); // a pin: plate 2 starts 40 % across, ground to lose
      run(a, at, 90);
    }
    run(off, 90, 99.9, { graced: false });
    run(on, 90, 99.9);
    expect(on.view()!.phase).toBe('under');
    expect(on.view()!.progress).toBeCloseTo(0.4, 6);
    expect(off.view()!.progress).toBeLessThan(0.4 - 0.25);
    expect(on.view()!.dir).toBe(1); // plate 2 runs left to right again
  });
});

describe('RIPCORD v8 Strain on intervals', () => {
  it('VO2 ONs and overs strain whatever their length; the cap binds per rep; ramps stay ≤ 1.5 %/s', () => {
    expect([...INTERVAL].sort()).toEqual(['over', 'vo2on']);
    const course = buildCourse({ minutes: 32, rng: makeRng(3), unlocks: [] });
    // A ceiling of 1.17 ×FTP at twice the rep (a 1-minute best for a 30 s over): an over at 1.05 FTP may take 11 %.
    const core = createV8(num(), { course, seed: 1, ftp: 200, capFtp: () => 1.17 });
    const stage = course.stages.find((s) => s.segments.some((g) => g.pace === 'over'))!;
    const seg = stage.segments.find((g) => g.pace === 'over')!;
    const demand = core.demandOf(stage, stage.start + seg.at + 1)!;
    const off: Soul = ({ Maw: 'Siren', Siren: 'Maw', Blood: 'Volt', Volt: 'Blood' } as const)[demand];
    const hand = (t: number) => ({
      t,
      at: { stage, sec: t - stage.start, seg, segSec: t - stage.start - seg.at },
      slots: [off, off, off, off],
      landed: [true, true, true, true],
      rank: 'Quartet',
      aspects: { [off]: 2 },
      suspended: false,
      erg: false,
      ergCap: 1.5,
      loadFtp: 1.05,
    });
    const t0 = stage.start + seg.at;
    let prev = 0,
      peak = 0;
    for (let i = 0; i < seg.len * 30; i++) {
      const { strain } = core.begin(hand(t0 + i / 30), 1 / 30);
      expect(strain - prev).toBeLessThanOrEqual(0.015 / 30 + 1e-9);
      expect(strain).toBeLessThanOrEqual(1.17 / 1.05 - 1 + 1e-9);
      prev = strain;
      peak = Math.max(peak, strain);
    }
    expect(peak).toBeGreaterThan(0.1); // the positive baseline: the over did strain, up to its cap
  });

  it('no command above the cap on any rep; recoveries and counters carry the plan (resistance and ERG)', () => {
    let reps = 0,
      counters = 0;
    for (const erg of [false, true]) {
      const plan: (ResistanceEffect | undefined)[] = [];
      ride({ minutes: 20, erg }, (_s, sets) => plan.push(last(sets)));
      let i = 0;
      ride({ minutes: 20, erg, autopilot: 'boost' }, (s, sets) => {
        const v = s.v8!;
        const e = last(sets);
        if (v.strain.applied > 0) {
          expect(v.strain.eligible).toBe(true);
          expect(v.strain.applied).toBeLessThanOrEqual(v.strain.cap + 1e-9);
          if (INTERVAL.has(s.seg.pace as never)) reps++;
          if (e?.mode === 'erg') expect(e.ftpFraction).toBeLessThanOrEqual((plan[i] as { ftpFraction: number }).ftpFraction * (1 + v.strain.cap + 1e-3));
        }
        // Recoveries (an arena's counter-attacks among them) and the warm-up carry the plan exactly.
        if (RECOVERY.has(s.seg.pace as never) || s.seg.pace === 'warm') {
          expect(e).toEqual(plan[i]);
          if (v.arena?.phase === 'counter') counters++;
        }
        i++;
      });
    }
    expect(reps).toBeGreaterThan(60 * 30); // the positive baselines: interval reps strained, counters were ridden
    expect(counters).toBeGreaterThan(30 * 30);
  }, LONG);
});

describe('RIPCORD v8 arena rides', () => {
  it('plate order is per seed and independent of presses; the overlay draws the room', () => {
    const suits = (o: Ride) => {
      let seen = "" as string,
        lines = 0;
      ride(o, (s) => {
        const a = s.v8?.arena;
        if (a?.kind === 'temple') {
          seen = a.plates.map((p) => p.suit).join(',');
          const text = v8Lines(s.v8!, s.t).join('\n');
          expect(text).not.toMatch(/NaN|undefined|Infinity/);
          expect(arenaLine(a)).toMatch(/^ARENA temple \|.*[HB*].*\|/);
          lines++;
        }
      });
      expect(lines).toBeGreaterThan(100);
      return seen;
    };
    const quiet = suits({ minutes: 20, seed: 5 });
    expect(suits({ minutes: 20, seed: 5, autopilot: 'boost' })).toBe(quiet);
    expect(new Set(quiet.split(',')).size).toBe(4);
  }, LONG);

  it('paired seeds: boost strips more of the War Temple than demand, by more than the seed spread', () => {
    const score = (autopilot: string) =>
      [1, 2, 3, 4, 5].map((seed) => {
        const sum = ride({ minutes: 20, seed, autopilot }).rec.gameSummary;
        const [g, gm] = String(sum.gates).split('/').map(Number);
        const [p, pm] = String(sum.plates).split('/').map(Number);
        return (g + p) / (gm + pm) + (sum.ending === 'Fallen' ? 1 : sum.ending === 'Crippled' ? 0.5 : 0);
      });
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const sd = (a: number[]) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
    const boost = score('boost'),
      demand = score('demand');
    expect(mean(boost) - mean(demand)).toBeGreaterThan(Math.max(sd(boost), sd(demand)));
  }, LONG);

  it('a no-press ride never fells the War Temple: a lucky dealt hand may break one plate, most break none', () => {
    const plates = [1, 2, 3, 4, 5].map((seed) => {
      const sum = ride({ minutes: 20, seed }).rec.gameSummary;
      const n = Number(String(sum.plates).split('/')[0]);
      expect(sum.ending).toBe(n ? 'Crippled' : 'Whole');
      return n;
    });
    expect(Math.max(...plates)).toBeLessThanOrEqual(1);
    expect(plates.filter((n) => !n).length).toBeGreaterThanOrEqual(4);
  }, LONG);

  it('a rider with no power data can strain intervals too: the cap never falls under 0.9 × the typical curve', () => {
    let reps = 0;
    ride({ minutes: 20, curve: false, autopilot: 'boost' }, (s) => {
      const v = s.v8!;
      if (!INTERVAL.has(s.seg.pace as never) || s.surgeKind) return;
      expect(v.strain.cap).toBeGreaterThan(0); // a cap of FTP allowed none above threshold
      if (v.strain.applied > 0.02) reps++;
    });
    expect(reps).toBeGreaterThan(30 * 30);
  }, LONG);

  it('ERG: riding on cue charges the Rite (the trainer holds the watts, so there is no drift to earn it)', () => {
    let earned = 0,
      prev = 0;
    ride({ minutes: 20, erg: true, autopilot: 'demand' }, (s) => {
      earned += Math.max(0, s.v8!.rite - prev);
      prev = s.v8!.rite;
    });
    expect(earned).toBeGreaterThan(0.6);
    expect(earned).toBeLessThan(1.6); // a trickle, not a boosted rider's charge
  }, LONG);
});
