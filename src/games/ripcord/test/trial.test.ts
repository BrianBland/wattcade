import { expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { trials } from '../sim/trial';
import { resolve, souls, type Soul } from '../sim/build';
import { section } from '../sim/ride';
import { cathedralCourse } from '../sim/course';

const stage = (room: number) => cathedralCourse.stages[room];

const session = () =>
  createGameSession({ game, input: new InputHub(), profile: testProfile(), fake: { script: 'follow-cue' }, simOpts: { minutes: 12 } });
for (const [soul, erg, low, high, watts] of [
  ['Wolf', false, 101, 107, 140],
  ['Storm', false, 106, null, 140],
  ['Bell', false, 93, 99, 140],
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
