import { describe, expect, it } from 'vitest';
import { createGameSession, runHeadless, testProfile, TuningRegistry } from '../../../core';
import { TimelineInput } from '../../../core/inputs';
import { makeRng } from '../../../core/rng';
import { SCRIPTS } from '../../../core/scripts';
import { module as game } from '../index';
import { buildCourse } from '../sim/course';
import type { State } from '../sim/game';
import { createStakes as stakesOf, endingOf, planBlinds, templeLayers, type BlindPlan, type StakesFrame } from '../sim/stakes';
import type { Num, Pace } from '../sim/types';

// Stakes: health from landed hits, the hanged death, the districts' gates and the War Temple's condition. None of it may
// touch the trainer.
const num: Num = (_k, d) => () => d;
/** Gates 100 m down the road and a War Temple of two plates. */
const createStakes = (n: Num, plans: readonly BlindPlan[]) => stakesOf(n, plans, { toll: () => 100, plates: ['a', 'b'] });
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
  name: 'Night Market gate',
  order: 0,
  last: false,
  start: 0,
  endsAt: 100,
  ...o,
});
/** `n` districts of `len` s; the last is the War Temple's (no gate). */
const districts = (n: number, len: number) => Array.from({ length: n }, (_, i) => blind({ district: i, order: i, last: i === n - 1, start: i * len, endsAt: (i + 1) * len }));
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

  it('lands the same however long he has been off cue (no ramp), and spaces hits', () => {
    const fresh = createStakes(num, []);
    ride(fresh, 0, 1);
    expect(fresh.open()).toBe(true);
    fresh.hit(false);
    const late = createStakes(num, []);
    ride(late, 0, 30);
    late.hit(false);
    expect(1 - late.health).toBeCloseTo(1 - fresh.health);
    // inside hurtGapS the hero is not open: combat blocks the attack, and a hit would cost nothing
    const before = late.health;
    expect(late.open()).toBe(false);
    late.hit(false);
    expect(late.health).toBe(before);
    late.tick(frame(30 + 3.1));
    expect(late.open()).toBe(true);
    late.hit(true);
    expect(before - late.health).toBeCloseTo((1 - fresh.health) * 1.5);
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
    expect(s.dying).toMatchObject({ at: 30 - 1 / 30 });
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

describe('RIPCORD stakes: gates', () => {
  it('plans one gate per district in order, the War Temple’s last, and none at daybreak', () => {
    const course = buildCourse({ minutes: 32, rng: makeRng(99) });
    const a = planBlinds(course, { name: (d) => 'D' + d, skip: (d) => d === 6 });
    expect(a.map((b) => b.district)).toEqual([...new Set(course.stages.map((s) => s.district))].filter((d) => d !== 6));
    expect(a.map((b) => b.last)).toEqual(a.map((_, i) => i === a.length - 1));
    for (let i = 1; i < a.length; i++) expect(a[i].start).toBe(a[i - 1].endsAt);
  });

  it('opens when its metres are covered, and keeps them through a death', () => {
    const s = createStakes(num, districts(2, 100));
    ride(s, 0, 5);
    expect(s.view().blind).toMatchObject({ toll: 100, dealt: 0, state: 'open', layer: 'armour' });
    s.advance(60);
    s.hurt(2, 'slam');
    s.advance(10); // hanged: nobody covers ground
    ride(s, 5, 20);
    expect(s.run).toBe(2);
    expect(s.view().blind).toMatchObject({ toll: 100, dealt: 60, endsAt: 100 });
    s.advance(40);
    expect(s.drain()).toEqual([{ type: 'blind-cleared', district: 0, name: 'Night Market gate', layer: 'armour' }]);
    expect(s.view()).toMatchObject({ cleared: 1, temple: { layers: 2, max: 3, stripped: ['armour'] } });
  });

  it('never hangs anyone for a missed gate: the War Temple keeps that layer', () => {
    const s = createStakes(num, districts(2, 100));
    expect(ride(s, 0, 101)).toContainEqual({ type: 'blind-failed', district: 0, name: 'Night Market gate', layer: 'armour' });
    expect(s.dying).toBeNull();
    expect(s.deaths).toBe(0);
    expect(s.missedShare).toBe(1);
    expect(s.view().temple).toEqual({ layers: 3, max: 3, stripped: [] });
  });

  it('names the Temple layers outermost first, the heart last', () => {
    expect(templeLayers(1)).toEqual(['heart']);
    expect(new Set(templeLayers(12)).size).toBe(12);
  });

  it('the War Temple fight alone decides the ending; missed gates only report their share', () => {
    expect(endingOf(4, 1, true)).toBe('fallen');
    expect(endingOf(4, 1, false)).toBe('crippled'); // every plate, but the chase was lost
    expect(endingOf(1, 1, false)).toBe('crippled');
    expect(endingOf(0, 1, false)).toBe('whole');
    const play = (metres: number, plates: number, chase = false) => {
      const s = createStakes(num, districts(4, 10));
      ride(s, 0, 35, { on: true }, () => s.advance(metres));
      expect(s.ending).toBeNull(); // undecided until its district ends
      for (let n = 0; n < plates; n++) s.plate(n, true);
      if (chase) s.chase();
      const endings = ride(s, 35, 41, { on: true }).filter((e) => e.type === 'ending');
      expect(endings).toHaveLength(1);
      expect(s.view().endedAt).toBeCloseTo(40, 1);
      return s;
    };
    const missed = play(0, 1);
    expect([missed.missedShare, missed.ending]).toEqual([1, 'crippled']);
    const paid = play(1, 0);
    expect([paid.missedShare, paid.ending]).toEqual([0, 'whole']);
    const fallen = play(1, 2, true);
    expect(fallen.ending).toBe('fallen');
    expect(fallen.view().temple).toEqual({ layers: 0, max: 5, stripped: ['armour', 'cannons', 'left leg', 'a', 'b'] });
    expect(play(1, 2).ending).toBe('crippled');
  });

  it("holds the next gate's meter while a missed one's title shows (metres in the hold still count)", () => {
    const s = createStakes(num, districts(3, 100));
    ride(s, 0, 100.5);
    expect(s.view().last).toMatchObject({ district: 0, state: 'failed' });
    expect(s.view().blind).toBeNull(); // "Temple keeps its armour" reads alone
    s.advance(4);
    ride(s, 100.5, 102.3);
    expect(s.view().blind).toBeNull();
    ride(s, 102.3, 103);
    expect(s.view().blind).toMatchObject({ district: 1, dealt: 4 });
    // a gate opened early holds nothing: the next district's meter opens at its start
    const early = createStakes(num, districts(3, 100));
    ride(early, 0, 10, { on: true }, () => early.advance(6));
    ride(early, 10, 100.1);
    expect(early.view().blind).toMatchObject({ district: 1 });
  });

  it('saves and loads', () => {
    const s = createStakes(num, districts(2, 100));
    ride(s, 0, 30);
    s.hurt(0.3, 'slam');
    s.advance(6);
    const copy = createStakes(num, districts(2, 100));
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
    const spared = run32('z2', 7, { 'ripcord.hurtPerHit': 0, 'ripcord.bossSlamHurt': 0 });
    expect(spared.summary.deaths).toBe(0);
    expect(hanged.mixerCommands).toEqual(spared.mixerCommands);
  }, 60_000);

  it("lands the War Temple's slams on an off-cue rider and lets an on-cue one dodge them", () => {
    // v6: off cue, a slam that can't hurt (just after a hit) rolls over him instead of showing a free dodge
    type Atk = { n: number; hit: number; kind: string };
    const slams = (script: 'follow-cue' | 'z2') => {
      const profile = testProfile();
      const s = createGameSession({ game, profile, input: new TimelineInput(SCRIPTS[script].input), seed: 7, simOpts: { minutes: 32 }, fake: { script } });
      s.step(1500 * 30);
      let n = 0,
        hurt = 0,
        dodge = 0,
        atk: Atk | null = null;
      const seen = new Set<number>();
      for (let i = 0; i < 300 * 30; i++) {
        s.step(1);
        const v = s.sim.snapshot() as State;
        for (const f of v.fx)
          if (!seen.has(f.id)) {
            seen.add(f.id);
            if (atk && Math.abs(f.at - atk.hit) < 0.05) (f.kind === 'hurt' ? hurt++ : f.kind === 'dodge' ? dodge++ : 0);
          }
        const a = v.boss?.attack as Atk | undefined;
        if (a && a.n !== atk?.n) (atk = a), a.kind !== 'summon' && n++;
      }
      return { n, hurt, dodge };
    };
    const on = slams('follow-cue'),
      off = slams('z2');
    expect(on.n).toBeGreaterThan(15);
    expect(on.hurt).toBe(0);
    expect(on.dodge).toBeGreaterThan(on.n * 0.8);
    expect(off.hurt).toBeGreaterThan(0);
    expect(off.dodge).toBeLessThan(off.n * 0.5);
  }, 120_000);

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
      const s = createGameSession({ game, profile, input: new TimelineInput(SCRIPTS[script].input), seed: 3, simOpts: { minutes: 20 }, fake: { script } });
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
