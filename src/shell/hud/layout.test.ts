import { expect, it } from 'vitest';
import { controllerPresent } from './layout';

it('detects idle Ride and gamepad connections without using the last input source', () => {
  expect(controllerPresent(true)).toBe(true);
  expect(controllerPresent(false, [null, { connected: true }])).toBe(true);
  expect(controllerPresent(false, [{ connected: false }, null])).toBe(false);
  expect(controllerPresent(false)).toBe(false);
});
