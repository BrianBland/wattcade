// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { emptyCanvases, holdPicture } from './heldPicture';

const copied: [HTMLCanvasElement, HTMLCanvasElement][] = [];
/** A game's surface: a 3D canvas, an empty one, and a HUD line. Canvases can be copied unless `none`. */
function game(none = false) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) { return none ? null : { drawImage: (from: HTMLCanvasElement) => copied.push([from, this]) }; } as never);
  document.body.innerHTML = '<div class="mount"><div><canvas width="200" height="100"></canvas><canvas width="0" height="0"></canvas><p class="hud">Lap 1</p></div></div>';
  return document.querySelector<HTMLElement>('.mount')!;
}
afterEach(() => { vi.restoreAllMocks(); copied.length = 0; document.body.innerHTML = ''; });

it('copies what is on screen right after it is drawn, and covers what comes in later', () => {
  const mount = game(), [canvas] = mount.querySelectorAll('canvas'), hud = mount.querySelector('.hud')!;
  const letGo = holdPicture(mount, () => { hud.textContent = 'Lap 2'; expect(copied).toHaveLength(0); });
  mount.firstElementChild!.remove(); // the old game goes
  const held = mount.firstElementChild as HTMLElement, copy = held.querySelector('canvas')!;
  expect(copied).toEqual([[canvas, copy]]); expect([copy.width, copy.height]).toEqual([200, 100]);
  expect(held.textContent).toBe('Lap 2'); expect(held.hasAttribute('inert')).toBe(true); expect(mount.style.isolation).toBe('isolate');
  letGo(); letGo();
  expect(mount.children).toHaveLength(0); expect(mount.style.isolation).toBe(''); expect([copy.width, copy.height]).toEqual([0, 0]); // its memory is given back
});
it('copies to plain memory, but for a canvas under a CSS filter', () => {
  const mount = game(); mount.querySelector('div')!.insertAdjacentHTML('beforeend', '<canvas style="filter: blur(16px)"></canvas>');
  holdPicture(mount, () => {});
  expect(vi.mocked(HTMLCanvasElement.prototype.getContext).mock.calls).toEqual([['2d', { willReadFrequently: true }], ['2d', { willReadFrequently: false }]]);
});
it.each([['the canvas cannot be copied', true, () => {}], ['the game cannot draw', false, () => { throw new Error('context lost'); }]] as const)('holds nothing when %s', (_, none, draw) => {
  const mount = game(none), before = mount.innerHTML, letGo = holdPicture(mount, draw);
  expect(mount.innerHTML).toBe(before); expect(mount.style.isolation).toBe(''); letGo();
});
it('empties canvases, smaller first and then without their graphics context, once', () => {
  const log: string[] = []; let lost = false;
  const flat = document.createElement('canvas'), gl = document.createElement('canvas');
  gl.getContext = ((type: string) => type === 'webgl2' ? { isContextLost: () => lost, getExtension: () => ({ loseContext: () => { lost = true; log.push(`lost at ${gl.width}x${gl.height}`); } }) } : null) as never;
  flat.getContext = (() => null) as never;
  emptyCanvases([flat, gl]); emptyCanvases([flat, gl]); // a game that let go by itself is left alone
  expect([flat.width, flat.height]).toEqual([1, 1]); expect(log).toEqual(['lost at 1x1']);
});
