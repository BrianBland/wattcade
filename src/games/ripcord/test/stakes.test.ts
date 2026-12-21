import { describe, expect, it } from 'vitest';
import { createGameSession, runHeadless, testProfile, TuningRegistry } from '../../../core';
import { TimelineInput } from '../../../core/inputs';
import { makeRng } from '../../../core/rng';
import { SCRIPTS } from '../../../core/scripts';
import { module as game } from '../index';
import { souls } from '../sim/build';
import { buildCourse } from '../sim/course';
import type { State } from '../sim/game';
import { arenaEndingOf, createStakes, endingOf, finaleMult, planBlinds, templeLayers, type BlindPlan, type StakesFrame, type StakesNum } from '../sim/stakes';
import type { Pace } from '../sim/types';

// Stakes (v5b): health from landed hits, the hanged death, the district blinds and the War Temple's condition. None of
// it may touch the trainer.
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

  it('lands the same however long he has been off cue (no ramp), and spaces hits', () => {
    const fresh = createStakes(num, []);
    ride(fresh, 0, 1);
    expect(fresh.open()).toBe(true);
    fresh.hit(false);
    const late = createStakes(num, []);
    ride(late, 0, 30);
    late.hit(false);
    expect(1 - late.health).toBeCloseTo(1 - fresh.health);
    expect(1 - late.health).toBeCloseTo(0.026);
    // inside hurtGapS the hero is not open: combat blocks the attack, and a hit would cost nothing
    const before = late.health;
    expect(late.open()).toBe(false);
    late.hit(false);
    expect(late.health).toBe(before);
    late.tick(frame(30 + 3.1));
    expect(late.open()).toBe(true);
    late.hit(true);
    expect(before - late.health).toBeCloseTo(0.026 * 1.5);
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
    // never on the heart (the last blind), while the others still roll theirs
    expect(Array.from({ length: 40 }, (_, i) => planBlinds(course, i, opts).at(-1)!.ward).every((w) => !w)).toBe(true);
    const wards = Array.from({ length: 40 }, (_, i) => planBlinds(course, i, opts).filter((b) => b.ward).length);
    expect(Math.max(...wards)).toBeGreaterThan(0);
    expect(Math.min(...wards)).toBeLessThan(a.length - 2);
    expect(planBlinds(buildCourse({ minutes: 12, rng: () => 0, unlocks: [] }), 0, opts)).toEqual([]);
  });

  it('clears when the toll is paid, counting a ward', () => {
    const s = createStakes(tuned({ blindTollPerS: 1 }), [blind({ ward: { soul: souls[0], rule: 'cancel' } })]);
    s.tick(frame(1, { on: true }));
    expect(s.view().blind).toMatchObject({ toll: 100, dealt: 0, state: 'open' });
    s.deal(50, souls[0]); // cancelled
    expect(s.view().blind!.dealt).toBe(0);
    s.deal(50, 'blade');
    s.deal(100, 'blade'); // one hit pays at most blindHitCap (6)
    expect(s.view().blind!.dealt).toBe(12);
    for (let i = 0; i < 14; i++) s.deal(6, 'blade');
    expect(s.drain()).toEqual([]);
    s.deal(6, 'blade');
    expect(s.drain()).toEqual([{ type: 'blind-cleared', district: 1, name: 'Night Market toll', layer: 'heart' }]);
    expect(s.cleared).toBe(1);
    expect(s.view().cleared).toBe(1); // the ride card reads it from snapshot.stakes
    const double = createStakes(tuned({ blindTollPerS: 1 }), [blind({ ward: { soul: souls[1], rule: 'double' } })]);
    double.tick(frame(1, { on: true }));
    double.deal(5, souls[1]);
    expect(double.view().blind!.dealt).toBe(10);
    // Off cue, damage pays only blindOffCue (0.25) of itself.
    const off = createStakes(tuned({ blindTollPerS: 1 }), [blind()]);
    off.tick(frame(1));
    off.deal(4, 'blade');
    expect(off.view().blind!.dealt).toBe(1);
  });

  it('never hangs anyone for a missed toll: the War Temple keeps that layer', () => {
    const s = createStakes(num, [blind()]);
    const events = ride(s, 0, 101);
    expect(events).toContainEqual({ type: 'blind-failed', district: 1, name: 'Night Market toll', layer: 'heart' });
    expect(s.dying).toBeNull();
    expect(s.deaths).toBe(0);
    expect(s.view().temple).toEqual({ layers: 1, max: 1, stripped: [] });
  });

  it('strips one layer per paid blind and decides the ending when the last district ends', () => {
    const plans = [0, 1, 2, 3].map((i) => blind({ district: i, order: i, last: i === 3, start: i * 10, endsAt: (i + 1) * 10 }));
    const pay = (paid: number[]) => {
      const s = createStakes(tuned({ blindTollPerS: 0.1 }), plans);
      const out: ReturnType<typeof s.drain> = [];
      for (let i = 0; i <= 40 * 30; i++) {
        s.tick(frame(i / 30, { on: true }));
        const d = Math.floor(i / 300);
        if (paid.includes(d) && i % 300 === 30) s.deal(6, 'blade');
        out.push(...s.drain());
      }
      return { s, out };
    };
    const all = pay([0, 1, 2, 3]);
    expect(all.s.view().temple).toEqual({ layers: 0, max: 4, stripped: ['armour', 'cannons', 'left leg', 'heart'] });
    expect(all.s.ending).toBe('fallen');
    expect(all.out.filter((e) => e.type === 'ending')).toEqual([{ type: 'ending', ending: 'fallen', stripped: 4, max: 4 }]);
    // decided as the last district ends, not when its toll was paid (the horizon Temple's ending beat starts here)
    expect(all.s.view().last!.at).toBeCloseTo(31, 0);
    expect(all.s.view().endedAt).toBeCloseTo(40, 1);
    // v6: paying the War Temple fight (the heart) fells it whatever it still carried (that only made its toll bigger).
    // Missed: 60 % or more stripped (templeCrippledShare) limps off, fewer walks away whole. Before its end: undecided.
    expect(pay([0, 1, 3]).s.ending).toBe('fallen');
    expect(pay([0, 3]).s.ending).toBe('fallen');
    expect(pay([0, 1, 2]).s.ending).toBe('crippled');
    expect(pay([0, 1]).s.ending).toBe('whole');
    const few = pay([1]);
    expect(few.s.ending).toBe('whole');
    expect(few.out.filter((e) => e.type === 'blind-failed').map((e) => (e as { layer: string }).layer)).toEqual(['armour', 'left leg', 'heart']);
    const early = createStakes(num, plans);
    ride(early, 0, 39);
    expect(early.ending).toBeNull();
    expect(early.view().endedAt).toBeNull();
    expect(createStakes(num, []).view()).toMatchObject({ temple: { layers: 0, max: 0, stripped: [] }, ending: null });
  });

  it('names the Temple layers outermost first, the heart last', () => {
    expect(templeLayers(1)).toEqual(['heart']);
    expect(templeLayers(4)).toEqual(['armour', 'cannons', 'left leg', 'heart']);
    expect(templeLayers(6)).toEqual(['armour', 'cannons', 'left leg', 'bell', 'right leg', 'heart']);
    expect(new Set(templeLayers(12)).size).toBe(12);
    expect(endingOf(6, 6, 0.5)).toBe('fallen');
    expect(endingOf(3, 6, 0.5)).toBe('crippled');
    expect(endingOf(2, 6, 0.5)).toBe('whole');
    expect(endingOf(4, 6, 0.6, true)).toBe('fallen');
    expect(endingOf(5, 6, 0.6, false)).toBe('crippled');
  });

  it('v8: the War Temple fight alone decides the ending; missed gates only report their share', () => {
    expect(arenaEndingOf(4, 1, true)).toBe('fallen');
    expect(arenaEndingOf(4, 1, false)).toBe('crippled'); // every plate, but the chase was lost
    expect(arenaEndingOf(1, 1, false)).toBe('crippled');
    expect(arenaEndingOf(0, 1, false)).toBe('whole');
    // Every outer gate missed, one plate broken: crippled. Every gate paid, no plate: whole.
    const plans = [0, 1, 2, 3].map((i) => blind({ district: i, order: i, last: i === 3, start: i * 10, endsAt: (i + 1) * 10 }));
    const v8 = (metres: number, plates: number) => {
      const s = createStakes(num, plans, { toll: () => 10, plates: ['a', 'b'] });
      for (let t = 0; t <= 41; t += 0.1) {
        s.tick({ t, dt: 0.1, moving: true, on: true, settling: false, pace: 'tempo' });
        s.advance(metres);
        if (Math.abs(t - 35) < 0.05) for (let n = 0; n < plates; n++) s.plate(n, true);
      }
      return s;
    };
    const missed = v8(0, 1);
    expect(missed.missedShare).toBe(1);
    expect(missed.ending).toBe('crippled');
    const paid = v8(1, 0);
    expect(paid.missedShare).toBe(0);
    expect(paid.ending).toBe('whole');
  });

  it('carries every layer the ride kept into the War Temple fight: its toll grows by blindCarry per layer', () => {
    expect(finaleMult(1.2, 0.25, 0)).toBeCloseTo(1.2);
    expect(finaleMult(1.2, 0.25, 2)).toBeCloseTo(1.7);
    const plans = [0, 1, 2].map((i) => blind({ district: i, order: i, last: i === 2, start: i * 100, endsAt: (i + 1) * 100 }));
    const toll = (paid: number[]) => {
      const s = createStakes(tuned({ blindTollPerS: 1, blindCarry: 0.25, blindFinale: 1.2 }), plans);
      ride(s, 0, 203, { on: true }, (t) => {
        if (paid.includes(Math.floor(t / 100)) && t % 100 > 1) s.deal(6, 'blade');
      });
      return s.view().blind!.toll;
    };
    expect(toll([0, 1])).toBe(120); // every outer layer stripped: the bare heart
    expect(toll([0])).toBe(145);
    expect(toll([])).toBe(170);
  });

  it("holds the next toll's meter while a missed blind's title shows (blows in the hold still count)", () => {
    const plans = [0, 1].map((i) => blind({ district: i, order: i, last: i === 1, start: i * 100, endsAt: (i + 1) * 100 }));
    const s = createStakes(tuned({ blindHoldS: 2.4 }), plans);
    ride(s, 0, 100.5);
    expect(s.view().last).toMatchObject({ district: 0, state: 'failed' });
    expect(s.view().blind).toBeNull(); // "TEMPLE KEEPS ITS ARMOUR" reads alone
    s.deal(4, 'blade');
    ride(s, 100.5, 102.3);
    expect(s.view().blind).toBeNull();
    ride(s, 102.3, 103);
    expect(s.view().blind).toMatchObject({ district: 1, dealt: 1 }); // off cue: 4 × blindOffCue 0.25
    // a blind paid early holds nothing: the next district's meter opens at its start
    const early = createStakes(tuned({ blindTollPerS: 0.01 }), plans);
    ride(early, 0, 10, { on: true }, () => early.deal(6, 'blade'));
    ride(early, 10, 100.1);
    expect(early.view().blind).toMatchObject({ district: 1 });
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
    s.tick(frame(30, { on: true }));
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

  it('fells the War Temple for a rider who stripped it all ride, with room to spare; off cue it carries layers and stands', () => {
    const last = (r: ReturnType<typeof run32>) => r.events.filter((e) => /blind-(cleared|failed)/.test(e.type)).at(-1)!.type;
    // v6: the plain follow-cue rider pays every toll on seeds 7 and 9 (seed 9 was its thinnest heart margin over
    // seeds 1-10 at 32 min: 11 %), so the War Temple falls, and its only death is the ending (no mid-fight "slain").
    for (const seed of [7, 9]) {
      const r = run32('follow-cue', seed);
      expect(r.summary.blinds).toBe(6);
      expect(last(r)).toBe('ripcord-blind-cleared');
      expect(r.summary.ending).toBe('Fallen');
      expect(r.summary.archbishop).toBe('Slain');
      const boss = r.events.filter((e) => e.type === 'ripcord-boss');
      expect(boss).toHaveLength(1);
      expect(boss[0].t).toBeCloseTo(r.events.find((e) => e.type === 'ripcord-ending')!.t, 3);
      // the fight never says "slain" or "limps away" for the War Temple on its own
      expect(r.events.some((e) => e.type === 'ripcord-boss-fled' && e.data?.boss === 'archbishop')).toBe(false);
      // still slain only by paying it: a heavier heart toll leaves it crippled, and no "boss" event fires
      const heavy = run32('follow-cue', seed, { 'ripcord.blindFinale': 3 });
      expect(heavy.summary.ending).toBe('Crippled');
      expect(heavy.summary.archbishop).toBe('Crippled');
      expect(heavy.events.some((e) => e.type === 'ripcord-boss')).toBe(false);
      expect(heavy.summary.deaths).toBe(0); // missing the Temple's blind hangs nobody
    }
    // Mash (≈45 % on cue) misses outer tolls, so the Temple brings them into the fight and its heart holds.
    const mash = run32('mash', 7);
    expect(Number(mash.summary.blinds)).toBeLessThan(6);
    expect(last(mash)).toBe('ripcord-blind-failed');
    expect(mash.summary.ending).not.toBe('Fallen');
  }, 120_000);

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
