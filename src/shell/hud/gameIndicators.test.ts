import { expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../core';
import { InputHub } from '../../input';
import { getGame } from '../../games/registry';
import { synthTimeline } from '../../media/synth/queue';
import { actionIndicators } from './ActionIndicators';

for (const [gameId, buttons] of [
  ['warmup', []], ['towerdefense', ['y','z','b']], ['dungeon', ['a','b','y','z']],
  ['cadenza', []], ['watershed', []], ['starfighter', ['a']], ['hamster', []], ['lighthouse', []],
] as const) it(`${gameId} publishes only its real cooldown/trigger statuses`, () => {
  const session = createGameSession({ game: getGame(gameId)!, profile: testProfile(), input: new InputHub(), fake: { script: 'z2' }, seed: 3,
    media: { timeline: synthTimeline({ style: 'edm', songs: 1, short: true }) }, simOpts: { autopilot: true, skipGarage: true, actionBot: true } });
  try {
    session.step(150);
    const hud = session.sim.hud!();
    expect(actionIndicators(hud.controls ?? []).map(h => h.id)).toEqual(buttons);
    if (gameId === 'warmup') expect(hud.touchControls).toEqual([]);
    if (gameId === 'cadenza') expect(hud.touchControls).toEqual(['z', 'a']);
    if (gameId === 'hamster') { expect(hud.touchControls).not.toContain('up'); expect(hud.touchControls).not.toContain('down'); expect(hud.touchControls).not.toContain('a'); expect(hud.touchControls).not.toContain('z'); }
    const state = session.sim.snapshot() as any;
    if (gameId === 'starfighter') expect(actionIndicators(hud.controls!)[0].fill).toBeCloseTo(state.charge / 100);
    // watershed's boost is a cadence surge (no button), so outside gate levels it publishes no action indicator
  } finally { session.sim.dispose?.(); }
});
