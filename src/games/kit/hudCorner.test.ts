import { expect, it } from 'vitest';
import { cornerLift } from './hudCorner';

const W = 1180, H = 820, NONE = { top: 0, left: 0, right: 0, bottom: 0 };
const mark = { x: W - 72, y: H - 72, w: 72, h: 72 };

it('lifts only what sits over the corner, by the part outside insets.bottom', () => {
  expect(cornerLift({ ...NONE, occlusions: [mark] }, H, W - 200, 180)).toBe(72);
  expect(cornerLift({ ...NONE, occlusions: [mark] }, H, 380, 420)).toBe(0); // beside it
  expect(cornerLift({ ...NONE, bottom: 20, occlusions: [{ ...mark, y: mark.y - 20 }] }, H, W - 200, 180)).toBe(72); // on top of the safe area
});
it('ignores a top corner, the full bar and missing shapes', () => {
  expect(cornerLift({ ...NONE, occlusions: [{ ...mark, y: 0 }] }, H, W - 200, 180)).toBe(0);
  expect(cornerLift({ ...NONE, bottom: 59, occlusions: [{ x: 0, y: H - 59, w: W, h: 59 }] }, H, W - 200, 180)).toBe(0);
  expect(cornerLift({ ...NONE, bottom: 59 }, H, W - 200, 180)).toBe(0);
  expect(cornerLift(null, H, 0, W)).toBe(0);
});
