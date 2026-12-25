import { describe, expect, it } from 'vitest';
import type { Button, InputState, TrainerCommand } from '../contracts';
import { ResistanceMixer } from './mixer';
import { TuningRegistry } from './tuning';
import { testProfile } from './testProfile';
import { FtmsTrainer } from '../devices/ftms/trainer';
import { fakeKickr } from '../devices/fakeKickr';

function input(pressed: Button[] = []): InputState { return { pressed: new Set(pressed), held: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'keyboard' }; }
function setup(native = true) {
  const sent: TrainerCommand[] = []; let enabled = native, revision = 0;
  const m = new ResistanceMixer({ profile: () => testProfile(), tuning: new TuningRegistry({ storage: null }).scoped('core'),
    nativeShifting: () => enabled, trainerRevision: () => revision,
    send: async c => { sent.push(c); return { ok: true }; } });
  m.useVirtualGears(true); m.set({ id: 'hill', mode: 'sim', gradePct: 2 });
  return { m, sent, native: (v: boolean) => { enabled = v; }, reconnect: () => { revision++; } };
}
it('shifts all 24 native gears promptly without altering the game hill', () => {
  const { m, sent } = setup();
  expect(m.gear).toBe(12);
  m.tick(1 / 30, input());
  m.tick(1 / 30, input(['shiftUpR']));
  expect(sent).toEqual([{ mode: 'sim', gradePct: 2, virtualGear: 12 }, { mode: 'sim', gradePct: 2, virtualGear: 13 }]);
  for (let i = 0; i < 30; i++) m.tick(1 / 30, input(['shiftUpL']));
  expect(m.gear).toBe(24); expect(m.compute()).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 24 });
  for (let i = 0; i < 30; i++) m.tick(1 / 30, input(['shiftDnR']));
  expect(m.gear).toBe(1); expect(m.compute()).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 1 });
});
it('preserves ERG watts and restores the chosen gear in sim', () => {
  const { m } = setup();
  m.set({ id: 'workout', mode: 'erg', watts: 150, priority: 5 });
  m.tick(1 / 30, input(['shiftUpL'])); expect(m.compute()).toEqual({ mode: 'erg', watts: 150 });
  m.clear('workout'); expect(m.compute()).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 13 });
  m.useVirtualGears(false); expect(m.compute()).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 12 });
});
it('uses the easiest native gear for panic, then restores the selected gear', () => {
  const { m, sent } = setup(); m.tick(1 / 30, input(['shiftUpL']));
  m.panic(true); expect(sent.at(-1)).toEqual({ mode: 'sim', gradePct: 0, virtualGear: 1 });
  m.panic(false); m.tick(1 / 30, input()); expect(sent.at(-1)).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 13 });
});
it('resends the selected gear after reconnect and falls back when the trainer changes', () => {
  const { m, sent, reconnect, native } = setup(); m.tick(1 / 30, input(['shiftUpL']));
  reconnect(); m.tick(1 / 30, input());
  expect(sent).toHaveLength(2); expect(sent.at(-1)).toEqual({ mode: 'sim', gradePct: 2, virtualGear: 13 });
  native(false); m.tick(1 / 30, input(['shiftUpL']));
  expect(m.gear).toBe(7); expect(m.compute()).toEqual({ mode: 'sim', gradePct: 2.8 });
});

describe('a shift on a moving hill', () => {
  const TICK = 1 / 30;
  /** `seconds` of a road that never stands still, with presses at the given ticks: every command with its tick, and where the hill moved. */
  function ride(road: (t: number) => number, presses: Record<number, Button>, seconds = 60) {
    const { m, sent } = setup(), log: Array<{ tick: number; gradePct: number; virtualGear?: number }> = [];
    for (let tick = 0; tick < seconds * 30; tick++) {
      m.set({ id: 'hill', mode: 'sim', gradePct: road(tick * TICK) });
      const n = sent.length; m.tick(TICK, input(presses[tick] ? [presses[tick]] : []));
      for (const c of sent.slice(n)) if (c.mode === 'sim') log.push({ tick, gradePct: c.gradePct, virtualGear: c.virtualGear });
    }
    return { m, log, hills: log.filter((c, i) => c.gradePct !== log[i - 1]?.gradePct).map(({ tick, gradePct }) => ({ tick, gradePct })) };
  }
  // An odd step visits every moment between two hills; one burst of ten; ten more a tick apart.
  const presses: Record<number, Button> = {};
  for (let tick = 40; tick < 1500; tick += 37) presses[tick] = tick % 2 ? 'shiftUpR' : 'shiftDnL';
  for (let i = 0; i < 10; i++) { presses[1550 + i * 5] = 'shiftUpL'; presses[1650 + i] = 'shiftDnR'; }

  it.each([['rolling', (t: number) => 2 + 3 * Math.sin(t / 8)], ['steep', (t: number) => 2 + 4 * Math.sin(t / 2)], ['almost flat', (t: number) => 2 + 0.15 * Math.sin(t / 8)]])(
    'sends the gear alone and at once, and leaves every hill its value and time (%s)', (_name, road) => {
      const plain = ride(road, {}), shifted = ride(road, presses);
      expect(shifted.hills).toEqual(plain.hills);
      let gear = 12;
      for (const [tick, b] of Object.entries(presses)) {
        gear += b.startsWith('shiftUp') ? 1 : -1;
        expect(shifted.log.find((c) => c.tick === +tick)).toMatchObject({ virtualGear: gear });
      }
      expect(shifted.log.length).toBeLessThanOrEqual(plain.log.length + Object.keys(presses).length);
    });

  it('still sends hill and gear together after a refused command', async () => {
    const sent: TrainerCommand[] = [];
    const m = new ResistanceMixer({ profile: () => testProfile(), tuning: new TuningRegistry({ storage: null }).scoped('core'), nativeShifting: () => true, send: async (c) => { sent.push(c); return { ok: sent.length > 1 }; } });
    m.useVirtualGears(true); m.set({ id: 'hill', mode: 'sim', gradePct: 2 }); m.tick(TICK, input()); await Promise.resolve();
    m.set({ id: 'hill', mode: 'sim', gradePct: 2.1 }); m.tick(TICK, input(['shiftUpR']));
    expect(sent.at(-1)).toEqual({ mode: 'sim', gradePct: 2.1, virtualGear: 13 });
  });

  it('writes one thing to a KICKR: the ratio', async () => {
    const f = fakeKickr(), trainer = await FtmsTrainer.connectDevice(f.device), done: Array<Promise<unknown>> = [];
    const m = new ResistanceMixer({ profile: () => testProfile(), tuning: new TuningRegistry({ storage: null }).scoped('core'), nativeShifting: () => true, send: (c) => { const p = trainer.apply(c); done.push(p); return p; } });
    m.useVirtualGears(true); m.set({ id: 'hill', mode: 'sim', gradePct: 2 }); m.tick(TICK, input()); await Promise.all(done);
    f.order.length = 0; m.set({ id: 'hill', mode: 'sim', gradePct: 2.1 }); m.tick(TICK, input(['shiftUpR'])); await Promise.all(done);
    expect(f.order).toEqual(['native']);
    for (let i = 0; i < 30; i++) m.tick(TICK, input()); m.set({ id: 'hill', mode: 'sim', gradePct: 2.3 }); m.tick(TICK, input()); await Promise.all(done);
    expect(f.order).toEqual(['native', 'ftms:17', 'native']); // the next hill, with its ratio after it as before
    await trainer.disconnect();
  });
});
