// Which games run without the shell's bar, and what the shell then relies on (GameChrome 'mark' in contracts.ts).
import { expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../core';
import { synthTimeline } from '../media/synth/queue';
import { allGames } from './registry';

const of = (hud: string | undefined) => allGames.filter((g) => g.chrome?.hud === hud).map((g) => g.id).sort();
it('keeps the list of games without the bar', () => {
  expect(of('mark')).toEqual(['cadenza', 'watershed']);
  expect(of('minimal')).toEqual(['ripcord', 'spinfu', 'towerdefense']);
});

for (const game of allGames.filter((g) => g.chrome?.hud === 'mark')) it(`${game.id}: its menu takes taps itself, and its HUD stays complete for riders who bring the bar back`, () => {
  const start = (playing: boolean) => createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 3,
    media: { timeline: synthTimeline({ style: 'edm', songs: 1, short: true }) }, simOpts: { autopilot: playing } });
  const menu = start(false), play = start(true);
  try {
    menu.step(5); play.step(30 * 40);
    if (menu.sim.inMenu?.()) expect(menu.sim.hud?.()?.touchControls).toEqual([]);
    expect(play.sim.inMenu?.() ?? false).toBe(false);
    const hud = play.sim.hud!()!, chrome = game.chrome!, sides = chrome.hud === 'mark' ? chrome.sides : undefined;
    expect(hud.targetZone ?? hud.targetCadence).toBeDefined();
    const buttons = new Set(hud.controls?.map((c) => c.button));
    if (sides) for (const b of [sides.left, sides.right]) { expect(buttons).toContain(b); expect(hud.touchControls).toContain(b); }
  } finally { menu.sim.dispose?.(); play.sim.dispose?.(); }
});
