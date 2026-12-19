import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, runHeadless, testProfile } from '../../../core';
import { InputHub, ScriptedInput } from '../../../input';
import { module as game } from '../index';
import { scenarios } from '../scenarios';
import { bestThird, strikes, type Soul } from '../sim/wheel';
import type { State } from '../sim/game';
import { layout } from '../render/layout';

describe('RIPCORD', () => {
  for (const scenario of scenarios)
    it(scenario.name, () => {
      const run = runHeadless({ game, ...scenario });
      expect(run.simMinutes).toBe(12);
      expect(scenario.assert(run.summary, run.stats, run)).toEqual([]);
    });
  it('three Wolves give 75% pack odds from two independent tries', () => {
    const wheel: Soul[] = ['Wolf', 'Wolf', 'Wolf', 'Blood', 'Storm', 'Bell'];
    const wins = wheel.flatMap((a) => wheel.map((b) => bestThird(['Wolf', 'Wolf'], a, b))).filter((s) => s === 'Wolf');
    expect(wins.length).toBe(27);
    expect(bestThird(['Storm', 'Blood'], 'Blood', 'Wolf')).toBe('Blood');
    expect(strikes('Storm', ['Copper', 'Conductor'], [])).toEqual(['Storm', 'Blood', 'Storm']);
    expect(strikes('Bell', ['Choir'], ['Wolf', 'Storm'])).toEqual(['Storm', 'Wolf']);
  });
  for (const script of ['follow-cue', 'z2'])
    it('ERG ' + script + ' separates the legs from the load', () => {
      const dataHub = new DataHub();
      dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
      const s = createGameSession({ game, dataHub, profile: testProfile(), input: new InputHub(), fake: { script } });
      const rooms = new Set<number>();
      for (let i = 0; i < 720; i++) {
        s.step(30);
        const snap = s.sim.snapshot() as State;
        rooms.add(snap.room);
        if (snap.fx.length > 128 || snap.enemies.length > 32) throw new Error('Unbounded combat state');
        if (i === 283 || i === 292) expect(snap.hooks.powerFtp).toBeCloseTo(0.94);
        if (i === 292) expect(snap.hooks.cadence).toBeGreaterThan(95);
      }
      expect(rooms.size).toBe(12);
      expect(s.commands.some((c) => c.mode === 'erg')).toBe(true);
      expect(s.commands.some((c) => c.mode === 'resistance')).toBe(false);
      expect(s.finish().gameSummary.surges).toBe(script === 'follow-cue' ? 3 : 0);
    });
  it('casts once on A, chooses via paddle and touch, takes the revealed legendary hands free', () => {
    const input = new InputHub();
    input.setScript(
      new ScriptedInput([
        { t: 61, press: 'a' },
        { t: 62, release: 'a' },
        { t: 188, paddleR: 0.9 },
        { t: 189, paddleR: 0 },
      ]),
    );
    const s = createGameSession({ game, profile: testProfile(), input, fake: { script: 'follow-cue' } });
    const state = () => s.sim.snapshot() as State;
    s.step(60 * 30);
    expect(state().ready).toBe(true);
    s.step(3 * 30);
    expect(s.sim.summary().manual).toBe(1);
    expect(state().ready).toBe(false);
    s.step(248 * 30);
    expect(state().mods).toEqual(['Copper']);
    expect(state().draft).toBeTruthy();
    s.sim.receive?.('right');
    s.step(180 * 30);
    expect(state().draft?.rare).toBe(true);
    const prize = state().draft?.options[1];
    s.step(17 * 30);
    expect(state().mods).toEqual(['Copper', 'Choir', prize]);
    s.finish();
  });
  for (const [w, h] of [
    [1180, 820],
    [820, 1180],
    [960, 540],
  ])
    it('clears the HUD at ' + w, () => {
      const i = { bottom: 92, left: 0, right: 0, top: 0 };
      const l = layout(w, h, i);
      for (const r of [l.cast, ...l.choices]) {
        expect((r.y + r.h) * l.scale).toBeLessThan(h - i.bottom);
        expect((r.x + r.w) * l.scale).toBeLessThan(w);
      }
      expect(l.ground + 24).toBeLessThan(l.cast.y);
      expect(l.choices[0].x + l.choices[0].w).toBeLessThan(l.choices[1].x);
    });
});
