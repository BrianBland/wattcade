import { describe, expect, it } from 'vitest';
import { createGameSession, DataHub, runHeadless, testProfile } from '../../../core';
import { InputHub, ScriptedInput } from '../../../input';
import { module as game } from '../index';
import { scenarios } from '../scenarios';
import { createBuild, draw, teeth, sockets, souls, resolve } from '../sim/build';
import type { State } from '../sim/game';
import { layout } from '../render/layout';

describe('RIPCORD', () => {
  for (const scenario of scenarios)
    it(scenario.name, () => {
      const run = runHeadless({ game, ...scenario });
      expect(run.simMinutes).toBe(scenario.minutes);
      expect(scenario.assert(run.summary, run.stats, run)).toEqual([]);
    });
  it('uses local and drafted odds, excludes the discard and bounds echoes', () => {
    const wheel = teeth('Maw', ['Kennel']);
    expect(wheel.filter((v) => v === 'Maw')).toHaveLength(5);
    expect(teeth('Blood', []).filter((v) => v === 'Blood')).toHaveLength(4);
    expect(teeth('Blood', ['Speaker stack']).filter((v) => v === 'Siren')).toHaveLength(3);
    for (const discard of souls) {
      const pool = wheel.filter((v) => v !== discard);
      expect(pool.map((_, i) => draw(wheel, () => (i + 0.5) / pool.length, discard))).toEqual(pool);
    }
    const build = createBuild({ rng: () => 0, tuning: { num: (_k, d) => () => d }, unlocks: [] });
    build.take('copper');
    build.take('conductor');
    expect(build.rolled('Volt', ['Volt', 'Maw', 'Blood', 'Siren']).map((s) => s.soul)).toEqual(['Volt', 'Blood', 'Volt']);
    build.take('siren-choir');
    build.rolled('Maw', ['Volt', 'Maw', 'Blood', 'Siren']);
    expect(build.rolled('Siren', ['Volt', 'Maw', 'Blood', 'Siren']).map((s) => s.soul)).toEqual(['Maw', 'Volt']);
  });
  for (const script of ['follow-cue', 'z2'])
    it('ERG ' + script + ' separates the legs from the load', () => {
      const dataHub = new DataHub();
      dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
      const s = createGameSession({ game, dataHub, profile: testProfile(), input: new InputHub(), fake: { script }, simOpts: { minutes: 12 } });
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
  function play(input = new InputHub(), seed = 7) {
    const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
    const session = createGameSession({ game, profile: testProfile(), input, seed, fake: { script: 'follow-cue' }, simOpts: { minutes: 12 }, onEmit: (e) => events.push(e) });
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
        const input = new InputHub();
        input.setScript(new ScriptedInput([{ t: 49, press: button }]));
        const { session, state, events } = play(input);
        session.step(48 * 30);
        const before = state().slots;
        expect(state().reserves).toBe(3);
        session.step(4 * 30);
        expect(state().reserves).toBe(2);
        // v4: landing beside a held opposite burns both out and they respin free (`ripcord-burn` names the other).
        const burn = events.find((e) => e.type === 'ripcord-burn');
        const changed = state().slots.map((v, i) => v !== before[i]);
        if (burn) expect(changed.every((c, i) => !c || i === index || i === burn.data?.with)).toBe(true);
        else expect(changed).toEqual(sockets.map((_, i) => index === i));
        expect(session.finish().gameSummary.rerolls).toBe(1);
      });
    }
  it('keeps a capture as a wild chip: rerolls still work, the L paddle arms a free placement', () => {
    const input = new InputHub();
    input.setScript(
      new ScriptedInput([
        { t: 302.8, paddleL: -1 },
        { t: 303.2, paddleL: 0 },
      ]),
    );
    const { session, state, tap } = play(input);
    session.step(302 * 30);
    const { capture, slots, reserves } = state();
    expect(capture).toBeDefined();
    expect(reserves).toBeGreaterThan(0);
    // Never auto-armed: every socket still rerolls.
    expect(state().placing).toBe(false);
    expect(state().canRoll.every(Boolean)).toBe(true);
    const same = slots.findIndex((s) => s === capture);
    expect(same).not.toBe(-1);
    tap('store');
    expect(state().placing).toBe(true);
    expect(state().canRoll[same]).toBe(false);
    tap(sockets[same].face);
    expect(state().reserves).toBe(reserves);
    expect(state().capture).toBe(capture);
    tap('store');
    expect(state().placing).toBe(false);
    tap(sockets[same].face);
    expect(state().reserves).toBe(reserves - 1);
    expect(state().capture).toBe(capture);
    session.step(30);
    expect(state().placing).toBe(true);
    const before = state().slots;
    const other = before.findIndex((s) => s !== capture);
    tap(sockets[other].face);
    expect(state().capture).toBeUndefined();
    expect(state().slots[other]).toBe(capture);
    expect(state().reserves).toBe(reserves - 1);
    expect(session.finish().gameSummary.placed).toBe(1);
  });
  it('reserves the killing blow for the final chase and always reaches cooldown', () => {
    const { session, state } = play();
    session.step(650 * 30);
    expect(state().bossHp).toBe(0);
    expect(state().dead).toBe(false);
    expect(state().qualified).toBe(false);
    session.step(9 * 30);
    expect(state().qualified).toBe(true);
    expect(state().dead).toBe(true);
    session.step(2 * 30);
    expect(state().cue.kind).toBe('easy');
    session.finish();
  });
  it('sacrifices once on a held paddle and keeps draft input separate', () => {
    const input = new InputHub();
    input.setScript(
      new ScriptedInput([
        { t: 61, paddleR: 1 },
        { t: 110, paddleR: 0 },
        { t: 188, paddleR: 0.9 },
        { t: 189, paddleR: 0 },
      ]),
    );
    const { session: s, state, tap } = play(input);
    s.step(60 * 30);
    expect(state().ready).toBe(true);
    const first = state().hand.strength;
    s.step(Math.round(2.5 * 30)); // the jackpot's reels land first (1.1–1.5 s), then the finisher fires
    expect(state().fx.find((f) => f.kind === 'shadow')?.power).toBe(first);
    expect(state().ready).toBe(false);
    s.step(Math.round(123.5 * 30));
    // The first draft names the build (an aspect), the second brings a relic. The R paddle
    // takes the right card, a press takes it too, and the legendary is preselected.
    const opening = state().offer!;
    expect(opening.kind).toBe('aspect');
    expect(opening.options).toHaveLength(3);
    const right = opening.options[2].id;
    expect(state().canRoll.some(Boolean)).toBe(false);
    s.step(125 * 30);
    const ids = () => state().build.cards.map((c) => c.id);
    expect(ids()).toEqual([right]);
    const second = state().offer!;
    expect(second.kind).toBe('relic');
    tap('right');
    s.step(180 * 30);
    expect(state().offer?.kind).toBe('legendary');
    const prize = state().offer!.options[0].id;
    s.step(17 * 30);
    expect(ids()).toEqual([right, second.options[2].id, prize]);
    expect(s.finish().gameSummary.sacrifices).toBe(1);
  });
  it('changes the bonus during the preview, locks it at the bell and never changes trainer commands', () => {
    const { session, state, tap } = play();
    const control = play();
    session.step(145 * 30);
    const before = state().trial!;
    expect(before.soul).toBe('Maw');
    tap('y');
    session.step(2 * 30); // the reel lands before the new hand counts
    expect(state().trial!.soul).not.toBe(before.soul);
    session.step(4 * 30);
    const offer = state().trial!;
    tap('cast');
    expect(state().trial).toMatchObject({ soul: offer.soul, strength: offer.strength, required: offer.required });
    session.step(12 * 30);
    expect(state().trial).toBeNull();
    control.session.step(163 * 30 + 2);
    expect(session.commands.length).toBeGreaterThan(1);
    expect(session.commands).toEqual(control.session.commands);
    session.finish();
    control.session.finish();
  });
  for (const [w, h] of [
    [1180, 820],
    [820, 1180],
    [960, 540],
  ])
    it('clears the HUD at ' + w, () => {
      const i = { bottom: 92, left: 0, right: 0, top: 0 };
      const l = layout(w, h, i);
      for (const r of [l.store, l.cast, ...l.slots, ...l.choices]) {
        expect((r.y + r.h) * l.scale).toBeLessThan(h - i.bottom);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect((r.x + r.w) * l.scale).toBeLessThan(w);
      }
      const buttons = [l.store, ...l.slots, l.cast];
      for (const [i, a] of buttons.entries())
        for (const b of buttons.slice(i + 1))
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      expect(l.ground + 24).toBeLessThan(l.cast.y);
      expect(l.choices[0].x + l.choices[0].w).toBeLessThan(l.choices[1].x);
    });
});
