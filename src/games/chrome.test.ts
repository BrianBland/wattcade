// Variable chrome (GameHud.chrome): the games whose own world shows the effort hide the shell's power bar.
import { expect, it } from 'vitest';
import { allGames } from './registry';
import { createGameSession, NullInput, testProfile } from '../core';
import { synthTimeline } from '../media/synth/queue';

const HIDE = ['watershed', 'cadenza', 'lighthouse', 'cloudcup'];

it('hides the bar in Watershed, Cadenza, Keeper\'s Light and Scrapjet, in menus and in play, and nowhere else', () => {
  for (const game of allGames) for (const playing of [false, true]) {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' },
      media: { timeline: synthTimeline({ style: 'edm', songs: 1, short: true }) },
      simOpts: { autopilot: playing, skipGarage: playing } });
    try {
      s.step(30);
      expect(s.sim.hud?.()?.chrome ?? 'full', `${game.id} ${playing ? 'play' : 'menu'}`).toBe(HIDE.includes(game.id) ? 'none' : 'full');
    } finally { s.sim.dispose?.(); }
  }
});

it('gives Scrapjet\'s setup sign the race mapping for the controls card', () => {
  const game = allGames.find((g) => g.id === 'cloudcup')!;
  const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' } });
  try {
    s.step(5);
    expect(s.sim.inMenu?.()).toBe(true);
    expect(s.sim.hud?.()?.playControls?.map((c) => c.label)).toEqual(['Lean', 'Left', 'Right', 'Sweep left', 'Sweep right']);
  } finally { s.sim.dispose?.(); }
});
