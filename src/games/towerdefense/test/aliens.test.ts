import { describe, it, expect } from 'vitest';
import { NullInput, createGameSession, testProfile } from '../../../core';
import { module } from '../index';
import { KINDS } from '../sim/defs';
import type { Fx, TdSnapshot } from '../sim/types';
import { waveRole } from '../sim/waves';

describe('sim: death fx name the alien', () => {
  it('death fx carry the alien id and kind, and fire kills of reds are flagged', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'sprints' }, seed: 3, simOpts: { autopilot: true } });
    const deaths: Array<Extract<Fx, { kind: 'death' }>> = [];
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 1500 && !(deaths.length > 40 && deaths.some((d) => d.fire && d.color === 'red')); i++) {
      s.step(1);
      for (const f of (s.sim.snapshot() as TdSnapshot).fx) if (f.kind === 'death' && !seen.has(f.id)) { seen.add(f.id); deaths.push(f); }
    }
    expect(deaths.length).toBeGreaterThan(5);
    for (const d of deaths) { expect(d.eid).toBeGreaterThan(0); expect(Object.keys(KINDS)).toContain(d.ekind); }
    expect(deaths.some((d) => d.fire && d.color === 'red')).toBe(true); // a Flamer wave burns reds
  });
});

describe('boss intro fx', () => {
  it('the boss arrival emits a bossIntro fx with its wave', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'sprints' }, seed: 1, simOpts: { autopilot: true, skipGarage: true, startWave: 9 } });
    let intro: number | null = null;
    for (let i = 0; i < 30 * 60 * 15 && intro == null; i++) {
      s.step(1);
      const f = (s.sim.snapshot() as TdSnapshot).fx.find((x) => x.kind === 'bossIntro');
      if (f && f.kind === 'bossIntro') intro = f.wave;
    }
    expect(intro).not.toBeNull();
    expect(waveRole(intro!)).toBe('boss');
  });
});
