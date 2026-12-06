import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile, TimelineInput } from '../../../core';
import type { Button, CoachCue } from '../../../contracts';
import { module } from '../index';
import { PLOTS } from '../sim/layout';
import { BUILD_CUE, DECOR_CUE, LEARNED_HOLD_S, LhCoach, buildText } from '../sim/coach';

const taps = (...seq: Array<[number, Button]>) => new TimelineInput(seq.flatMap(([t, b]) => [{ t, press: b }, { t: t + 0.1, release: b }]));
function withSave(data: Record<string, unknown>) {
  const p = testProfile();
  (p.gameData as Record<string, unknown>).lighthouse = { v: 2, buildings: PLOTS.map(() => null), grow: [], meadow: 0, shipsDockedTotal: 0, stormsWeatheredTotal: 0, ...data };
  return p;
}
const cueOf = (cues: CoachCue[] | undefined, id: string) => cues?.find((c) => c.id === id);
const words = (t: string) => t.split(/\s+/).length;

describe('Keeper\'s Light build nudge as Coach cues', () => {
  it('names what the build menu opens on, in 8 words or fewer, with the A key', () => {
    const c = new LhCoach();
    const build = { row: 'cottage', name: 'Cottage', plot: 3 };
    const cue = cueOf(c.cues({ t: 1, watching: true, build, decor: false }), BUILD_CUE)!;
    expect(cue.show).toMatchObject({ button: 'a', text: 'You can build a Cottage' });
    for (const s of [build, { row: 'upgrade', name: 'Fisher\'s Cottage', plot: 1 }, { row: 'lens', name: 'lens', plot: -1 }]) expect(words(buildText(s))).toBeLessThanOrEqual(8);
    expect(buildText({ row: 'lens', name: 'lens', plot: -1 })).toBe('Upgrade the lighthouse lens');
  });

  it('is quiet with a menu open, and decorating comes up only when there is nothing to build', () => {
    const c = new LhCoach(), build = { row: 'garden', name: 'Garden', plot: 2 };
    expect(cueOf(c.cues({ t: 1, watching: true, build, decor: true }), BUILD_CUE)).toBeDefined(); // baseline
    expect(c.cues({ t: 1, watching: false, build, decor: true })).toEqual([]);
    expect(cueOf(c.cues({ t: 1, watching: true, build, decor: true }), DECOR_CUE)).toBeUndefined();
    expect(cueOf(c.cues({ t: 1, watching: true, build: null, decor: true }), DECOR_CUE)?.show?.button).toBe('a');
  });

  it('building and decorating are learned for a moment', () => {
    const c = new LhCoach(), build = { row: 'garden', name: 'Garden', plot: 2 };
    c.built(10); c.decorated(10);
    const now = c.cues({ t: 10.5, watching: true, build, decor: true });
    expect(cueOf(now, BUILD_CUE)?.learned).toBe(true);
    expect(cueOf(now, DECOR_CUE)?.learned).toBe(true);
    expect(cueOf(c.cues({ t: 10 + LEARNED_HOLD_S + 0.1, watching: true, build, decor: false }), BUILD_CUE)?.learned).toBeUndefined();
  });
});

describe('Keeper\'s Light sim publishes the nudge through hud().cues', () => {
  it('lists the build cue with the plot the menu opens on, and a rider build marks it learned', () => {
    const s = createGameSession({ game: module, profile: withSave({ coin: 999, timber: 999 }), input: taps([3, 'a'], [4, 'a']), fake: { script: 'z2' }, seed: 1 });
    s.step(30 * 2);
    const cue = cueOf(s.sim.hud?.()?.cues, BUILD_CUE)!;
    expect(cue.show?.button).toBe('a');
    const plot = (s.sim.snapshot() as { coachPlot: number | null }).coachPlot;
    expect(plot).not.toBeNull();
    s.step(30 * 1.5); // A opens the build menu: no nudge while it's open
    expect(cueOf(s.sim.hud?.()?.cues, BUILD_CUE)).toBeUndefined();
    expect((s.sim.snapshot() as { cursor: { plot: number } }).cursor.plot).toBe(plot); // the menu opens where the world glowed
    s.step(30 * 0.6); // A builds
    expect(cueOf(s.sim.hud?.()?.cues, BUILD_CUE)?.learned).toBe(true);
    expect((s.sim.snapshot() as { stats: { buildingsBuilt: number } }).stats.buildingsBuilt).toBe(1);
  });

  it('pushes no build toast of its own any more, and the autopilot never lists cues', () => {
    const s = createGameSession({ game: module, profile: withSave({ coin: 999, timber: 999 }), input: new NullInput(), fake: { script: 'z2' }, seed: 1 });
    s.step(30 * 120);
    const toasts = (s.sim.snapshot() as { toasts: Array<{ text: string }> }).toasts;
    expect(toasts.some((x) => /press A|press Y/.test(x.text))).toBe(false);
    expect(cueOf(s.sim.hud?.()?.cues, BUILD_CUE)).toBeDefined(); // baseline: a rider would be nudged
    const bot = createGameSession({ game: module, profile: withSave({ coin: 999, timber: 999 }), input: new NullInput(), fake: { script: 'z2' }, seed: 1, simOpts: { autopilot: true } });
    for (let i = 0; i < 60; i++) { bot.step(30); expect(bot.sim.hud?.()?.cues ?? []).toEqual([]); }
  });
});
