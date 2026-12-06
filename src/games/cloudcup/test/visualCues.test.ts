// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '..';
import { ChainHud } from '../render/chainHud';
import { PursuitBoard } from '../render/pursuitBoard';
import { raceCaption } from '../render/renderer';
import { pursuitClock, targetBand } from '../sim/pursuit';
import type { RaceView } from '../sim/race';

function race() {
  const session = createGameSession({ game, profile: testProfile(), fake: {}, input: new NullInput() });
  const s = session.sim.snapshot() as RaceView;
  session.finish();
  return { ...s, menu: false, course: 3 };
}

it('puts each wind-up on its source side and stows the rack during neutral riding', () => {
  const s = race(),
    dash = document.createElement('div'),
    hud = new ChainHud(dash);
  const rack = dash.querySelector<HTMLElement>('.sj-combat')!,
    warning = dash.querySelector<HTMLElement>('.sj-threat')!;
  s.rivals[0].windup = 0.6;
  for (const [x, side] of [
    [-0.5, 'left'],
    [0.5, 'right'],
  ] as const) {
    s.rivals[0].x = x;
    hud.update(s);
    expect(warning.hidden).toBe(false);
    expect(warning.dataset.side).toBe(side);
    expect(warning.getAttribute('aria-label')).toContain(side);
  }
  s.reload = 1.6;
  hud.update(s);
  expect(rack.style.getPropertyValue('--rearm')).toBe('50%');
  hud.update({ ...s, pursuit: pursuitClock() });
  expect(warning.hidden && rack.hidden).toBe(true);
});

it('keeps race decisions and results visible while the scene carries the passive captions', () => {
  const s = race();
  expect(raceCaption({ ...s, draft: 1 })).toMatchObject({ inWorld: true, cue: 'IN THE SLIPSTREAM' });
  expect(raceCaption({ ...s, fall: 1 }).inWorld).toBe(true);
  expect(raceCaption({ ...s, flight: 0.5 }).inWorld).toBe(true);
  expect(raceCaption({ ...s, slow: 2, draft: 1 }).cue).toContain('W clears early');
  expect(raceCaption({ ...s, finished: true, fall: 1 }).inWorld).toBe(false);
  expect(raceCaption({ ...s, course: 0, at: 155, draft: 1 })).toMatchObject({
    inWorld: false,
    cue: expect.stringContaining('BRIDGE'),
  });
});

it('exposes the exact power prescription and all three pacing directions', () => {
  const s = { ...race(), pursuit: pursuitClock() },
    board = new PursuitBoard();
  const [low, high] = targetBand(0, 0, s.tier).map((n) => Math.round(n * s.ftp));
  for (const [watts, direction] of [
    [low - 1, 'Build'],
    [low, 'Hold'],
    [high, 'Hold'],
    [high + 1, 'Ease'],
  ] as const) {
    board.update({ ...s, watts });
    expect(board.el.dataset.zone).toBe(direction);
    expect(board.el.querySelector('.sj-target')!.textContent).toBe(low + '–' + high + ' W');
    expect(board.el.querySelector('.sj-target')!.getAttribute('aria-label')).toContain(direction);
  }
});
