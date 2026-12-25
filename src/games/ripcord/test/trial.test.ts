import { expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { trials } from '../sim/trial';
import { resolve } from '../sim/build';
import { SOUL_LIST as souls } from '../sim/souls';
import type { Soul } from '../sim/types';
import { section } from '../sim/ride';
import { cathedralCourse } from '../sim/course';

const stage = (room: number) => cathedralCourse.stages[room];

const session = () =>
  createGameSession({ game, input: new InputHub(), profile: testProfile(), fake: { script: 'follow-cue' }, simOpts: { minutes: 12 } });
for (const [soul, erg, low, high, watts] of [
  ['Maw', false, 101, 107, 140],
  ['Volt', false, 106, null, 140],
  ['Siren', false, 93, 99, 140],
  ['Blood', false, 88, null, 164],
  ['Blood', true, 101, null, 140],
] as const)
  it(soul + ' in ' + (erg ? 'ERG' : 'resistance') + ' needs actual cadence and watts, pays once', () => {
    const s = session();
    s.step(145 * 30);
    const cue = { ...(s.sim.snapshot() as State).cue, erg };
    let power3s = 0;
    const bonus = trials({ ...s.ctx, bike: () => ({ ...s.ctx.bike(), power3s }) });
    const hand = resolve(Array<Soul>(4).fill(soul));
    bonus.update(stage(2), 26, resolve(souls), cue, 1 / 30);
    expect(bonus.current?.required).toBe(6);
    bonus.update(stage(2), 29, hand, cue, 1 / 30);
    expect(bonus.current).toMatchObject({ soul, low, high, watts, required: 8 });
    cue.rpm = low;
    for (let i = 0; i < 90; i++) bonus.update(stage(2), 30 + i / 30, hand, cue, 1 / 30);
    expect(bonus.current?.progress).toBe(0);
    power3s = watts;
    cue.rpm = high ? high + 1 : low - 1;
    for (let i = 0; i < 15; i++) bonus.update(stage(2), 33 + i / 30, hand, cue, 1 / 30);
    expect(bonus.current?.progress).toBe(0);
    cue.rpm = low;
    let wins = 0;
    for (let i = 0; i < 255; i++) if (bonus.update(stage(2), 33.5 + i / 30, hand, cue, 1 / 30)) wins++;
    expect(wins).toBe(1);
    expect(bonus.current?.won).toBe(true);
    bonus.update(stage(2), 42, hand, cue, 1 / 30);
    expect(bonus.current).toBeNull();
    s.finish();
  });
it('keeps bonus cues clear of recoveries and the next change of pace', () => {
  const s = session();
  const bonus = trials(s.ctx);
  const { hand, cue } = s.sim.snapshot() as State;
  const seen = new Set<number>();
  for (let room = 0; room < 12; room++)
    for (let sec = 0; sec < 60; sec++) {
      bonus.update(stage(room), sec, hand, cue, 1);
      if (!bonus.current) continue;
      seen.add(room);
      const road = section(cathedralCourse.at(room * 60 + sec));
      expect(road.pace).not.toBe('easy');
      expect(road.left).toBeGreaterThan(8);
      expect(road.push).toBe(false);
    }
  expect([...seen]).toEqual([2, 4, 6, 9, 10]);
  s.finish();
});
it('a compound form rides both parents in turn: the lead leg, then its partner, held longer', () => {
  const s = session();
  s.step(145 * 30);
  const cue = { ...(s.sim.snapshot() as State).cue, erg: false };
  let power3s = 140;
  const bonus = trials({ ...s.ctx, bike: () => ({ ...s.ctx.bike(), power3s }) });
  // Frenzy (Maw+Blood) carrying a Maw lead: Maw's lift first, then Blood's watts.
  const plain = resolve(['Maw', 'Maw', 'Maw', 'Maw']);
  const hand = { ...resolve(['Frenzy', 'Maw', 'Frenzy', 'Siren']), form: 'Frenzy' as const };
  expect(hand.lead).toBe('Maw');
  bonus.update(stage(2), 29, plain, cue, 1 / 30);
  expect(bonus.current).toMatchObject({ soul: 'Maw', rune: 'Maw', low: 101, high: 107 });
  expect(bonus.current!.phases).toHaveLength(1); // baseline: a plain soul has one leg
  bonus.update(stage(2), 29.1, hand, cue, 1 / 30);
  const t = bonus.current!;
  const base = 6 + 0.5 * (hand.strength - 1);
  expect(t).toMatchObject({ rune: 'Frenzy', soul: 'Maw', phase: 0, low: 101, high: 107, required: Math.min(base * 1.25, 9) });
  expect(t.phases.map((p) => p.soul)).toEqual(['Maw', 'Blood']);
  // The Maw leg alone carries it to half, then the Blood leg asks for watts it doesn't get.
  cue.rpm = 101;
  const half = t.required / 2;
  for (let i = 0; i < 30 * (half + 0.5); i++) bonus.update(stage(2), 32 + i / 30, hand, cue, 1 / 30);
  expect(bonus.current).toMatchObject({ progress: 0.5, phase: 1, soul: 'Blood', low: 88, high: null, watts: 164, won: false });
  power3s = 164;
  let wins = 0;
  const from = 32 + half + 0.5;
  expect(from + half).toBeLessThan(t.end); // the second leg fits the window
  for (let i = 0; i < 30 * (t.end - from); i++) if (bonus.update(stage(2), from + i / 30, hand, cue, 1 / 30)) wins++;
  expect(wins).toBe(1);
  s.finish();
});
