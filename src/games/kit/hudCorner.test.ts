import { expect, it } from 'vitest';
import { cornerLift, cornerLiftRight } from './hudCorner';

const W = 1180, H = 820;
const menu = { x: W - 52, y: H - 52, w: 44, h: 44 }; // the corner Menu button: 8 px off the bottom-right edges

it('lifts only boxes over a shape that reaches the bottom edge, by the part outside insets.bottom', () => {
  // a shape 8 px above the bottom still counts as touching it (the button's margin)
  const bottomEdge = { ...menu, h: 52 };
  expect(cornerLiftRight({ top: 0, left: 0, right: 0, bottom: 0, occlusions: [bottomEdge] }, W, H, 12, 132)).toBe(52);
  // a box left of the button is not lifted
  expect(cornerLift({ top: 0, left: 0, right: 0, bottom: 0, occlusions: [bottomEdge] }, H, 12, 400)).toBe(0);
  // with the full bar the corner is already inside insets.bottom
  const bar = { x: 0, y: H - 59, w: W, h: 59 };
  expect(cornerLiftRight({ top: 0, left: 0, right: 0, bottom: 59, occlusions: [bar] }, W, H, 12, 132)).toBe(0);
  // floating rows above the bottom edge are part of insets.bottom already, never a corner
  expect(cornerLiftRight({ top: 0, left: 0, right: 0, bottom: 0, occlusions: [{ x: 900, y: 700, w: 200, h: 40 }] }, W, H, 12, 132)).toBe(0);
  // no shape data: nothing to clear
  expect(cornerLiftRight({ top: 0, left: 0, right: 0, bottom: 40 }, W, H, 12, 132)).toBe(0);
  expect(cornerLiftRight(null, W, H, 12, 132)).toBe(0);
});
