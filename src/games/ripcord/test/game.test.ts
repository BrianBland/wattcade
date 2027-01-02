import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, testProfile, TimelineInput, TuningRegistry, type InputSource } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { createBuild, draw, teeth, sockets, resolve } from '../sim/build';
import { SOUL_LIST as souls } from '../sim/souls';
import type { State } from '../sim/game';

describe('RIPCORD', () => {
  it('uses local and drafted odds, excludes the discard and bounds echoes', () => {
    const wheel = teeth('Maw', ['Kennel']);
    expect(wheel.filter((v) => v === 'Maw')).toHaveLength(5);
    expect(teeth('Blood', []).filter((v) => v === 'Blood')).toHaveLength(4);
    expect(teeth('Blood', ['Speaker stack']).filter((v) => v === 'Siren')).toHaveLength(3);
    for (const discard of souls) {
      const pool = wheel.filter((v) => v !== discard);
      expect(pool.map((_, i) => draw(wheel, () => (i + 0.5) / pool.length, discard))).toEqual(pool);
    }
    const build = createBuild({ tuning: { num: (_k, d) => () => d }, unlocks: [] });
    build.take('copper');
    build.take('conductor');
    expect(build.rolled('Volt', ['Volt', 'Maw', 'Blood', 'Siren']).map((s) => s.soul)).toEqual(['Volt', 'Blood', 'Volt']);
    build.take('siren-choir');
    build.rolled('Maw', ['Volt', 'Maw', 'Blood', 'Siren']);
    expect(build.rolled('Siren', ['Volt', 'Maw', 'Blood', 'Siren']).map((s) => s.soul)).toEqual(['Maw', 'Volt']);
  });
  it('ERG separates the legs from the load', () => {
    const dataHub = new DataHub();
    dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const s = createGameSession({ game, dataHub, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, simOpts: { minutes: 20 } });
    let surges = 0;
    for (let i = 0; i < 1200; i++) {
      s.step(30);
      const snap = s.sim.snapshot() as State;
      if (snap.fx.length > 128 || snap.enemies.length > 32) throw new Error('Unbounded combat state');
      if (snap.cue.push && snap.surge > 0.2) {
        // a surge asks an ERG rider for legs, not watts
        surges++;
        expect(snap.hooks.cadence).toBeGreaterThan(95);
      }
    }
    expect(surges).toBeGreaterThan(5);
    expect(s.commands.some((c) => c.mode === 'erg')).toBe(true);
    expect(s.commands.some((c) => c.mode === 'resistance')).toBe(false);
    expect(s.finish().gameSummary.surges).toBe(3);
  });
  it('scores every four-socket hand, with ties led by the earliest socket', () => {
    const counts = [0, 0, 0, 0, 0];
    for (const a of souls)
      for (const b of souls)
        for (const c of souls)
          for (const d of souls) {
            const hand = resolve([a, b, c, d]);
            counts[hand.strength - 1]++;
            if (hand.partner || hand.strength === 1) expect(hand.lead).toBe(a);
          }
    expect(counts).toEqual([24, 144, 36, 48, 4]);
  });
  function play(input: InputSource = new InputHub(), seed = 7, o: { erg?: boolean; tuning?: Record<string, number> } = {}) {
    const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
    const tuningRegistry = new TuningRegistry({ profileId: 'test', storage: null });
    const dataHub = new DataHub();
    if (o.erg) dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const session = createGameSession({ game, profile: testProfile(), input, seed, fake: { script: 'follow-cue' }, simOpts: { minutes: 20 }, onEmit: (e) => events.push(e), tuningRegistry, ...(o.erg ? { dataHub } : {}) });
    for (const [k, v] of Object.entries(o.tuning ?? {})) tuningRegistry.set(k, v);
    const state = () => session.sim.snapshot() as State;
    const tap = (key: string) => {
      session.sim.receive?.(key);
      session.step(1);
    };
    return { session, state, tap, events };
  }
  for (const [index, slot] of sockets.entries())
    for (const button of [slot.arrow, slot.face]) {
      it('rerolls only ' + slot.face + ' once when holding ' + button, () => {
        const input = new TimelineInput([{ t: 49, press: button }]);
        const { session, state } = play(input);
        session.step(48 * 30);
        const before = state().slots;
        expect(state().reserves).toBe(3);
        session.step(4 * 30);
        expect(state().reserves).toBe(2);
        expect(state().slots.map((v, i) => v !== before[i])).toEqual(sockets.map((_, i) => index === i));
        expect(session.finish().gameSummary.rerolls).toBe(1);
      });
    }
  it('casts once on a held paddle and keeps draft input separate', () => {
    // When the charge fills on a ride with no presses: an ERG rider on cue earns a trickle, and a small Rite costs little.
    const cheap = { erg: true, tuning: { 'ripcord.v8RiteFtpS': 2 } };
    const plain = play(undefined, 7, cheap);
    while (!plain.state().ready && plain.state().t < 600) plain.session.step(3);
    const ready = plain.state().t;
    expect(ready).toBeLessThan(600);
    const input = new TimelineInput([
      { t: ready + 1, paddleR: 1 },
      { t: ready + 30, paddleR: 0 },
    ]);
    const { session: s, state, tap } = play(input, 7, cheap);
    s.step(Math.round(ready * 30));
    expect(state().ready).toBe(true);
    const first = state().hand.strength;
    s.step(Math.round(2.5 * 30)); // the jackpot's reels land first (1.1–1.5 s), then the finisher fires
    expect(state().fx.find((f) => f.kind === 'shadow')?.power).toBe(first);
    expect(state().ready).toBe(false);
    while (state().offer?.kind !== 'aspect' && state().t < 1100) s.step(3);
    // The first draft names the build (an aspect); a legendary from a broken boss may come before it. No socket rolls while it is open, and its direction takes the card.
    const opening = state().offer!;
    expect(opening.kind).toBe('aspect');
    expect(state().canRoll.some(Boolean)).toBe(false);
    const casts = state().fx.filter((f) => f.kind === 'shadow').length;
    const held = state().build.cards.map((c) => c.id);
    tap('right');
    s.step(45);
    expect(state().build.cards.map((c) => c.id)).toEqual([...held, opening.options.at(-1)!.id]);
    expect(state().fx.filter((f) => f.kind === 'shadow').length).toBe(casts);
    expect(s.finish().gameSummary.sacrifices).toBe(1);
  });
});
