import { expect, it } from 'vitest';
import { HR_LOST_MS, lostDevice, type Seen } from './lostDevice';

const st = (trainer: boolean, hr: boolean, busy = false) => ({ trainer: { connected: trainer, busy }, hr: { connected: hr, busy } });

it('says nothing about devices that were never connected', () => {
  expect(lostDevice(st(false, false), {}, 0)).toBe('');
});
it('keeps the trainer message up until it is back', () => {
  const seen: Seen = {};
  expect(lostDevice(st(true, false), seen, 0)).toBe('');
  expect(lostDevice(st(false, false, true), seen, 1000)).toBe('Trainer lost, reconnecting…');
  expect(lostDevice(st(false, false), seen, 90_000)).toBe('Trainer lost');
  expect(lostDevice(st(true, false), seen, 91_000)).toBe('');
});
it('drops the heart rate message after a while, says it again next time, and lets the trainer go first', () => {
  const seen: Seen = {};
  lostDevice(st(true, true), seen, 0);
  expect(lostDevice(st(true, false), seen, 1000)).toBe('Heart rate lost');
  expect(lostDevice(st(false, false), seen, 2000)).toBe('Trainer lost');
  expect(lostDevice(st(true, false), seen, 1000 + HR_LOST_MS)).toBe('');
  expect(lostDevice(st(true, true), seen, 20_000)).toBe('');
  expect(lostDevice(st(true, false), seen, 30_000)).toBe('Heart rate lost');
});
