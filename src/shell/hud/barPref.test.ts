// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import type { GameChrome } from '../../contracts';
import { rememberedInsets, rememberInsets } from '../game/gameInsets';
import { activeChrome, barOptional, loadPowerBar, savePowerBar, topRightTaken } from './barPref';

const mark: GameChrome = { hud: 'mark', mark: { color: '#fff', edge: '#000' } };
afterEach(() => localStorage.clear());

it('remembers the bar per game and only gives it back to games that can run without one', () => {
  expect(loadPowerBar('cadenza')).toBe(false);
  savePowerBar('cadenza', true);
  expect([loadPowerBar('cadenza'), loadPowerBar('watershed')]).toEqual([true, false]);
  savePowerBar('cadenza', false); expect(loadPowerBar('cadenza')).toBe(false);
  expect(activeChrome({ chrome: mark }, false)).toBe(mark);
  expect(activeChrome({ chrome: mark }, true)).toBeUndefined();
  const minimal: GameChrome = { hud: 'minimal' };
  expect(activeChrome({ chrome: minimal }, true)).toBe(minimal);
  expect([mark, minimal, undefined].map((chrome) => barOptional({ chrome }))).toEqual([true, false, false]);
});
it('knows when a button has the top right corner', () => {
  expect(topRightTaken(undefined)).toBe(false);
  expect(topRightTaken(mark)).toBe(false);
  expect(topRightTaken({ hud: 'mark', mark: { ...mark.mark, corner: 'top-right' } })).toBe(true);
  expect(topRightTaken({ hud: 'minimal' })).toBe(true);
  expect(topRightTaken({ hud: 'minimal', menu: { background: '#000', color: '#fff', corner: 'top-left' } })).toBe(false);
});
it('remembers a zero inset for a game without the bar, apart from what it had with one', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  rememberInsets('cadenza', 1180, 820, true, { ...none, bottom: 59 });
  rememberInsets('cadenza', 1180, 820, true, none, true); // the mark hasn't been laid out yet
  expect(rememberedInsets('cadenza', 1180, 820, true, true)).toBeNull();
  const bare = { ...none, occlusions: [{ x: 1108, y: 748, w: 72, h: 72 }] };
  rememberInsets('cadenza', 1180, 820, true, bare, true);
  expect(rememberedInsets('cadenza', 1180, 820, true, true)).toEqual(bare);
  expect(rememberedInsets('cadenza', 1180, 820, true)?.bottom).toBe(59);
});
