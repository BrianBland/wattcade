import { describe, expect, it } from 'vitest';
import { createGameSession, runHeadless, testProfile, TuningRegistry } from '../../../core';
import { TimelineInput } from '../../../core/inputs';
import { makeRng } from '../../../core/rng';
import { SCRIPTS } from '../../../core/scripts';
import { module as game } from '../index';
import { souls } from '../sim/build';
import { buildCourse } from '../sim/course';
import type { State } from '../sim/game';
import { createStakes, planBlinds, type BlindPlan, type StakesFrame, type StakesNum } from '../sim/stakes';
import type { Pace } from '../sim/types';

// Stakes (v4): health, the hanged death and the district blinds. None of it may touch the trainer.
const num: StakesNum = (_k, d) => () => d;
const tuned =
  (over: Record<string, number>): StakesNum =>
  (k, d) =>
  () =>
    over[k] ?? d;
const frame = (t: number, o: Partial<StakesFrame> = {}): StakesFrame => ({
  t,
  dt: 1 / 30,
  moving: true,
  on: false,
  settling: false,
  pace: 'threshold',
  ...o,
});
const blind = (o: Partial<BlindPlan> = {}): BlindPlan => ({
  district: 1,
  name: 'Night Market toll',
  order: 0,
  last: false,
  start: 0,
  endsAt: 100,
  ward: null,
  ...o,
});
/** Run the stakes from t0 to t1 at 30 Hz, all with the same frame shape. */
function ride(s: ReturnType<typeof createStakes>, t0: number, t1: number, o: Partial<StakesFrame> = {}, each?: (t: number) => void) {
  for (let i = Math.round(t0 * 30); i < Math.round(t1 * 30); i++) {
    s.tick(frame(i / 30, o));
    each?.(i / 30);
  }
  return s.drain();
}

describe('RIPCORD stakes: health', () => {
  it('drains only on work segments, outside the settle grace, while moving', () => {
    const s = createStakes(num, []);
    ride(s, 0, 1);
    s.hit(true);
    expect(s.health).toBeLessThan(1); // positive baseline
    for (const gate of [{ moving: false }, { settling: true }, ...(['easy', 'float', 'vo2off'] as Pace[]).map((pace) => ({ pace }))]) {
      const g = createStakes(num, []);
      ride(g, 0, 30, gate);
      g.hit(true);
      g.hurt(0.5, 'slam');
      expect(g.health, JSON.stringify(gate)).toBe(1);
    }
  });

  it('lands harder the longer the hero has been off cue, and spaces hits', () => {
    const fresh = createStakes(num, []);
    ride(fresh, 0, 1);
    fresh.hit(false);
    const late = createStakes(num, []);
    ride(late, 0, 30);
    late.hit(false);
    expect(1 - late.health).toBeGreaterThan(3 * (1 - fresh.health));
    const before = late.health;
    late.hit(false); // inside hurtGapS
    expect(late.health).toBe(before);
    late.tick(frame(30 + 3.1));
    late.hit(false);
    expect(late.health).toBeLessThan(before);
  });

  it('regenerates on cue only, and takes heals', () => {
    const s = createStakes(num, []);
    ride(s, 0, 30);
    s.hurt(0.5, 'slam');
    const hurt = s.health;
    ride(s, 30, 40); // off cue
    expect(s.health).toBe(hurt);
    ride(s, 40, 50, { on: true });
    expect(s.health).toBeGreaterThan(hurt);
    const healed = s.health;
    s.heal(0.1);
    expect(s.health).toBeCloseTo(Math.min(1, healed + 0.1));
    expect(s.view().healAt).toBeCloseTo(50 - 1 / 30);
  });

  it('hangs the hero at zero, then starts a new run with full health and a grace', () => {
    const s = createStakes(num, []);
    ride(s, 0, 30);
    s.hurt(2, 'slam');
    expect(s.drain().map((e) => e.type)).toEqual(['hurt', 'death']);
    expect(s.dying).toMatchObject({ cause: 'health', at: 30 - 1 / 30 });
    expect(s.deaths).toBe(1);
    // The hanged beat: nothing hurts or heals while he swings.
    s.hurt(0.5, 'slam');
    s.heal(0.5);
    expect(s.health).toBe(0);
    const events = ride(s, 30, 34);
    expect(events.map((e) => e.type)).toEqual(['respawn']);
    expect(s.run).toBe(2);
    expect(s.health).toBe(1);
    expect(s.dying).toBeNull();
    s.hurt(0.5, 'slam'); // respawn grace
    expect(s.health).toBe(1);
    ride(s, 34, 40);
    s.hurt(0.5, 'slam');
    expect(s.health).toBe(0.5);
  });
});

describe('RIPCORD stakes: blinds', () => {
  it('plans one blind per district from its own fork, and none on the one-district cathedral', () => {
    const rng = makeRng(99);
    const course = buildCourse({ minutes: 32, rng, unlocks: [] });
    const opts = { wardChance: 0.5, wardFrom: 2, souls, name: (d: number) => 'D' + d, skip: (d: number) => d === 6 };
    const a = planBlinds(course, 1234, opts);
    expect(planBlinds(course, 1234, opts)).toEqual(a);
    expect(a.map((b) => b.district)).toEqual([...new Set(course.stages.map((s) => s.district))].filter((d) => d !== 6));
    expect(a.at(-1)!.last).toBe(true);
    expect(a.slice(0, 2).every((b) => !b.ward)).toBe(true);
    const wards = Array.from({ length: 40 }, (_, i) => planBlinds(course, i, opts).filter((b) => b.ward).length);
    expect(Math.max(...wards)).toBeGreaterThan(0);
    expect(Math.min(...wards)).toBeLessThan(a.length - 2);
    expect(planBlinds(buildCourse({ minutes: 12, rng: () => 0, unlocks: [] }), 0, opts)).toEqual([]);
  });

  it('clears when the toll is paid, counting a ward', () => {
    const s = createStakes(tuned({ blindTollPerS: 1 }), [blind({ ward: { soul: souls[0], rule: 'cancel' } })]);
    s.tick(frame(1));
    expect(s.view().blind).toMatchObject({ toll: 100, dealt: 0, state: 'open' });
    s.deal(50, souls[0]); // cancelled
    expect(s.view().blind!.dealt).toBe(0);
    s.deal(50, 'blade');
    s.deal(100, 'blade'); // one hit pays at most blindHitCap (6)
    expect(s.view().blind!.dealt).toBe(12);
    for (let i = 0; i < 14; i++) s.deal(6, 'blade');
    expect(s.drain()).toEqual([]);
    s.deal(6, 'blade');
    expect(s.drain()).toEqual([{ type: 'blind-cleared', district: 1, name: 'Night Market toll' }]);
    expect(s.cleared).toBe(1);
    expect(s.view().cleared).toBe(1); // the ride card reads it from snapshot.stakes
    const double = createStakes(tuned({ blindTollPerS: 1 }), [blind({ ward: { soul: souls[1], rule: 'double' } })]);
    double.tick(frame(1));
    double.deal(5, souls[1]);
    expect(double.view().blind!.dealt).toBe(10);
  });

  it('hangs a rider who misses the toll, but never one who did not ride', () => {
    const s = createStakes(num, [blind()]);
    const events = ride(s, 0, 101);
    expect(events).toContainEqual({ type: 'blind-failed', district: 1, name: 'Night Market toll', hanged: true });
    expect(s.dying?.cause).toBe('blind');
    const idle = createStakes(num, [blind()]);
    const quiet = ride(idle, 0, 101, { moving: false });
    expect(quiet).toEqual([{ type: 'blind-failed', district: 1, name: 'Night Market toll', hanged: false }]);
    expect(idle.deaths).toBe(0);
  });

  it('prorates the toll to the time left after a mid-district death', () => {
    const s = createStakes(tuned({ blindTollPerS: 1 }), [blind({ endsAt: 200 })]);
    ride(s, 0, 50);
    s.deal(6, 'blade');
    s.hurt(2, 'slam');
    ride(s, 50, 55);
    const b = s.view().blind!;
    expect(b.dealt).toBe(0);
    expect(b.toll).toBeCloseTo(200 * (200 - 52.4) / 200, -1);
  });

  it('saves and loads', () => {
    const s = createStakes(num, [blind()]);
    ride(s, 0, 30);
    s.hurt(0.3, 'slam');
    s.deal(6, 'blade');
    const copy = createStakes(num, [blind()]);
    copy.load(JSON.parse(JSON.stringify(s.save())));
    copy.tick(frame(30));
    expect(copy.view()).toMatchObject({ health: s.health, run: 1, blind: { dealt: 6 } });
  });
});

describe('RIPCORD stakes: in the ride', () => {
  const run32 = (script: string, seed: number, tuning?: Record<string, number>, simOpts: Record<string, unknown> = {}) =>
    runHeadless({ game, script, seed, minutes: 32, simOpts: { minutes: 32, ...simOpts }, tuning });

  it('never touches the trainer: hangings leave every trainer command as it was', () => {
    const hanged = run32('z2', 7);
    expect(Number(hanged.summary.deaths)).toBeGreaterThan(3); // positive baseline
    const spared = run32('z2', 7, { 'ripcord.hurtPerHit': 0, 'ripcord.bossSlamHurt': 0, 'ripcord.blindTollPerS': 0.01 });
    expect(spared.summary.deaths).toBe(0);
    expect(hanged.mixerCommands).toEqual(spared.mixerCommands);
  }, 60_000);

  it('needs a build for the War Temple blind: plain follow-cue misses it, the triples autopilot pays it', () => {
    const last = (r: ReturnType<typeof run32>) => r.events.filter((e) => /blind-(cleared|failed)/.test(e.type)).at(-1)!.type;
    // Seeds 7 and 9 (v4 souls: seed 3's plain rider now draws Black Mass and out-deals the rest; across seeds
    // 1-10 the triples autopilot deals ~15% more than the plain build, as before).
    const plain = [7, 9].map((seed) => run32('follow-cue', seed));
    for (const r of plain) {
      expect(r.summary.blinds).toBe(5);
      expect(last(r)).toBe('ripcord-blind-failed');
    }
    // A build pays it on at least one seed (a margin of a few percent today; tune `blindFinale` if builds move).
    const built = [7, 9].map((seed) => run32('follow-cue', seed, undefined, { autopilot: 'triples' }));
    expect(built.some((r) => r.summary.blinds === 6 && last(r) === 'ripcord-blind-cleared')).toBe(true);
  }, 60_000);

  it('keeps the ride going through a hanging: inMenu stays false, the hand is dealt again', () => {
    const profile = testProfile();
    const tuning = new TuningRegistry({ profileId: profile.id, storage: null });
    const s = createGameSession({ game, profile, input: new TimelineInput(SCRIPTS.z2.input), seed: 7, simOpts: { minutes: 32 }, fake: { script: 'z2' }, tuningRegistry: tuning });
    let died: State | null = null,
      after: State | null = null,
      checkpoints = 0;
    while (!s.sim.isOver() && !after) {
      s.step(1);
      const v = s.sim.snapshot() as State;
      expect(s.sim.inMenu?.() ?? false).toBe(false);
      if (v.stakes.dying) {
        died ??= v;
        if (s.sim.checkpoint?.()) checkpoints++;
        expect(v.canRoll.some(Boolean)).toBe(false);
      } else if (died) after = v;
    }
    expect(died && after).toBeTruthy();
    expect(checkpoints).toBe(0);
    expect(died!.fx.some((f) => f.kind === 'death')).toBe(true);
    expect(after!.stakes).toMatchObject({ health: 1, run: 2, deaths: 1 });
    expect(after!.fx.some((f) => f.kind === 'respawn')).toBe(true);
    expect(after!.t).toBeGreaterThan(died!.t);
  }, 60_000);

  it('clangs off armour off cue and never on cue', () => {
    const fx = (script: string) => {
      const profile = testProfile();
      const s = createGameSession({ game, profile, input: new TimelineInput(SCRIPTS[script].input), seed: 3, simOpts: { minutes: 12 }, fake: { script } });
      let clangs = 0;
      const seen = new Set<number>();
      while (!s.sim.isOver()) {
        s.step(1);
        for (const f of (s.sim.snapshot() as State).fx) if (f.kind === 'clang' && !seen.has(f.id)) (seen.add(f.id), clangs++);
      }
      return clangs;
    };
    expect(fx('z2')).toBeGreaterThan(20);
    expect(fx('follow-cue')).toBeLessThan(5);
  }, 60_000);

  it('labels districts in the theme while the renderers keep their keys', () => {
    const profile = testProfile();
    const s = createGameSession({ game, profile, input: new TimelineInput(SCRIPTS['follow-cue'].input), seed: 3, simOpts: { minutes: 32 }, fake: { script: 'follow-cue' } });
    const labels = new Set<string>();
    for (let i = 0; i < 32 * 60 * 2; i++) {
      s.step(15);
      const v = s.sim.snapshot() as State;
      labels.add(v.stage.label);
      if (s.sim.isOver()) break;
    }
    expect(labels).toContain('Antenna Roofs');
    expect(labels).toContain('The Heart');
    for (const l of labels) expect(l).not.toMatch(/bell|cathedral|ossuary|quarter/i);
  }, 60_000);
});
