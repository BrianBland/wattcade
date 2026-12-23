import { expect, it } from 'vitest';
import { edgeWidth, sideAt } from './sides';

it('halves the screen, or keeps to the outer strips below the top HUD when only the edges steer', () => {
  expect([10, 580, 600, 1170].map((x) => sideAt(x, 500, 1180, 820, false))).toEqual(['left', 'left', 'right', 'right']);
  const e = edgeWidth(1180);
  expect([10, e + 5, 600, 1180 - e - 5, 1175].map((x) => sideAt(x, 500, 1180, 820, true))).toEqual(['left', null, null, null, 'right']);
  expect(sideAt(10, 40, 1180, 820, true)).toBeNull();
  for (const w of [390, 844, 1366]) { expect(edgeWidth(w)).toBeGreaterThanOrEqual(64); expect(edgeWidth(w)).toBeLessThan(w * 0.2); }
});
