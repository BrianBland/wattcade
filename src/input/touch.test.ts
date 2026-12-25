// @vitest-environment jsdom
import { it, expect } from 'vitest';
import { InputHub } from './index';

it('an on-screen press is held until released', () => {
  const h = new InputHub(); h.holdTouch(1, 'a');
  h.beginTick(0.03); expect(h.state().held.has('a')).toBe(true); expect(h.state().source).toBe('touch');
  h.releaseTouch(1); h.beginTick(0.03); expect(h.state().held.has('a')).toBe(false);
});

it('triple-tap top-left corner -> toggleDebug', () => {
  let t = 0; const h = new InputHub({ now: () => t }); const got: string[] = [];
  h.onSystem((a) => got.push(a));
  const c = document.createElement('div'); document.body.appendChild(c); h.attachTouch(c);
  for (let i = 0; i < 3; i++) { c.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 10, clientY: 10 })); t += 200; }
  expect(got).toEqual(['toggleDebug']);
  c.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 300, clientY: 300 }));
  expect(got.length).toBe(1);
});
