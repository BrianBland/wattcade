import { describe, expect, it } from 'vitest';
import { makeRng, TuningRegistry } from '../../../core';
import { RECOVERY } from '../sim/archetypes';
import { buildCourse } from '../sim/course';
import { affinity, createV8, planDemands, planHeavies, pipsOf, workSeconds } from '../sim/v8';
import type { Soul } from '../sim/types';
import { v8Lines } from '../render/v8Debug';
import { last, LONG, ride } from './v8Ride';

// RIPCORD v8 (sim/v8.ts, DESIGN §9 property tests). The flag is off by default; these rides turn it on with
// simOpts.v8. Each suppression check is paired with a positive baseline, so none passes vacuously.

describe('RIPCORD v8 rules', () => {
  it('affinity reads the opposite ring; a compound is never opposed', () => {
    expect(affinity('Maw', 'Maw')).toBe('aligned');
    expect(affinity('Siren', 'Maw')).toBe('opposed');
    expect(affinity('Blood', 'Maw')).toBe('neutral');
    expect(affinity('Frenzy', 'Blood')).toBe('aligned'); // Maw + Blood
    for (const d of ['Maw', 'Blood', 'Volt', 'Siren'] as Soul[])
      for (const c of ['Frenzy', 'Grinder', 'Banshee', 'Feedback'] as const) expect(affinity(c, d)).not.toBe('opposed');
    expect(pipsOf('Grinder', { Volt: 2, Maw: 1 })).toBe(2);
  });

  it('home cult + incursions: home drives most work stages and the boss; incursions balance across suits', () => {
    const tally: Record<string, number> = { Maw: 0, Blood: 0, Volt: 0, Siren: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const course = buildCourse({ minutes: 32, rng: makeRng(seed), unlocks: [] });
      const plan = planDemands(course, seed);
      for (const s of course.stages) {
        const home = ({ 'Red Quarter': 'Blood', Foundry: 'Maw', 'Kennel Line': 'Volt', Ossuary: 'Siren' } as Record<string, Soul>)[s.districtName];
        if (!home || !s.segments.some((g) => !RECOVERY.has(g.pace) && g.pace !== 'warm')) continue;
        if (s.boss) expect(plan.suits[s.index]).toBe(home);
        if (plan.suits[s.index] !== home) tally[plan.suits[s.index]!]++;
      }
      // The War Temple demands all four once its district has four work stages.
      const temple = course.stages.filter((s) => s.districtName === 'Cathedral').map((s) => s.district)[0];
      const seq = plan.sequence(temple);
      expect(new Set(seq).size).toBe(Math.min(4, seq.length));
    }
    const n = Object.values(tally);
    expect(Math.min(...n)).toBeGreaterThan(0);
    expect(Math.max(...n) / Math.min(...n)).toBeLessThan(2);
  });

  it('heavies: one per 12 work seconds on stage time, its own stream', () => {
    const course = buildCourse({ minutes: 32, rng: makeRng(3), unlocks: [] });
    const a = planHeavies(course, 9, { every: 12, first: 3, jitter: 1 });
    expect(planHeavies(course, 9, { every: 12, first: 3, jitter: 1 })).toEqual(a);
    let work = 0;
    for (const s of course.stages) work += workSeconds(course, s.district) * (s === course.stages.find((x) => x.district === s.district) ? 1 : 0);
    expect(a.length).toBeGreaterThan(work / 14);
    expect(a.length).toBeLessThan(work / 10);
  });

  it('Strain: one tick to ease, the hold, then ≤ 1.5 %/s, never above the cap', () => {
    const tun = new TuningRegistry({ profileId: 'x', storage: null }).scoped('ripcord');
    const course = buildCourse({ minutes: 32, rng: makeRng(3), unlocks: [] });
    const core = createV8(tun.num.bind(tun), { course, seed: 1, ftp: 200, capFtp: () => 1 });
    // A tempo segment long enough to strain, with an opposed quartet (2 pips): 8 notches.
    const stage = course.stages.find((s) => s.segments.some((g) => g.pace === 'tempo' && g.len >= 60))!;
    const seg = stage.segments.find((g) => g.pace === 'tempo')!;
    const demand = core.demandOf(stage)!;
    const off: Soul = ({ Maw: 'Siren', Siren: 'Maw', Blood: 'Volt', Volt: 'Blood' } as const)[demand];
    const hand = (t: number) => ({
      t,
      at: { stage, sec: seg.at + (t - stage.start - seg.at), seg, segSec: t - stage.start - seg.at },
      slots: [off, off, off, off],
      landed: [true, true, true, true],
      rank: 'Quartet',
      aspects: { [off]: 2 },
      suspended: false,
      erg: false,
      ergCap: 1.5,
      loadFtp: 0.74,
    });
    const t0 = stage.start + seg.at;
    let prev = 0,
      peak = 0;
    for (let i = 0; i <= 30 * 30; i++) {
      const t = t0 + i / 30;
      const { strain } = core.begin(hand(t), 1 / 30);
      if (t - t0 < 2 - 1e-6) expect(strain).toBe(0); // the 2 s hold
      expect(strain - prev).toBeLessThanOrEqual(0.015 / 30 + 1e-9);
      expect(strain).toBeLessThanOrEqual(0.25 + 1e-9); // strainMax (8 notches × 5 % = 40 %)
      prev = strain;
      peak = Math.max(peak, strain);
    }
    expect(peak).toBeGreaterThan(0.24); // the positive baseline: it did ramp to the cap
    core.toggle(); // Slack
    expect(core.recheck(hand(t0 + 31)).strain).toBe(0);
  });
});

describe('RIPCORD v8 rides', () => {
  it('a no-press, no-aspect ride sends the plan exactly (flag on = flag off); a boosted ride does not', () => {
    for (const minutes of [12, 32] as const) {
      const off: unknown[] = [],
        on: unknown[] = [];
      ride({ minutes, v8: false }, (_s, sets) => off.push(last(sets)));
      ride({ minutes }, (_s, sets) => on.push(last(sets)));
      expect(on).toEqual(off);
    }
    const off: unknown[] = [],
      boost: unknown[] = [];
    ride({ minutes: 12, v8: false }, (_s, sets) => off.push(last(sets)));
    ride({ minutes: 12, autopilot: 'boost' }, (_s, sets) => boost.push(last(sets)));
    expect(boost).not.toEqual(off);
  }, LONG);

  it('an ease lands in the same tick: Slack drops the trainer to the plan at once (ERG)', () => {
    // Find a strained moment on a boosted ERG ride, then squeeze Slack there on the same seed.
    let at = -1;
    ride({ minutes: 20, erg: true, autopilot: 'boost' }, (s) => {
      if (at < 0 && s.v8!.strain.applied > 0.08) at = s.t;
    });
    expect(at).toBeGreaterThan(0);
    let before: number | undefined, after: number | undefined, plan: number | undefined, done = false;
    ride({ minutes: 20, erg: true, autopilot: 'boost', taps: [[at, 'slack']] }, (s, sets) => {
      const e = last(sets) as { ftpFraction?: number } | undefined;
      if (done) return;
      if (!s.v8!.strain.slack) before = e?.ftpFraction;
      else {
        after = e?.ftpFraction;
        plan = s.cue.plan!.loadFtp;
        done = true;
      }
    });
    expect(before!).toBeGreaterThan(plan! * 1.05);
    expect(after).toBeCloseTo(plan!, 9);
  }, LONG);

  it('a press never changes the next enemy or heavy (separate streams)', () => {
    const foes = (taps?: [number, string][]) => {
      const seen: string[] = [];
      ride({ minutes: 12, taps }, (s) => {
        if (s.t > 40 && s.t < 120) for (const e of s.enemies) if (!seen.includes(e.id + e.kind)) seen.push(e.id + e.kind);
      });
      return seen;
    };
    const quiet = foes();
    const pressed = foes([[30, 'Y'], [31, 'Z'], [32, 'A']]);
    expect(quiet.length).toBeGreaterThan(20);
    // Ids are shared with other fx serials, so compare the kinds in order.
    expect(pressed.map((x) => x.replace(/^\d+/, ''))).toEqual(quiet.map((x) => x.replace(/^\d+/, '')));
  }, LONG);

  it('the debug overlay reads every snapshot as finite text', () => {
    let n = 0;
    ride({ minutes: 12, seed: 4, autopilot: 'boost' }, (s) => {
      if (!s.v8) return;
      const text = v8Lines(s.v8, s.t).join('\n');
      expect(text).not.toMatch(/NaN|undefined|Infinity/);
      n++;
    });
    expect(n).toBeGreaterThan(100);
  }, LONG);
});
