import { expect, it } from 'vitest';
import { FrameGate } from './frameGate';

it.each([60, 120, 144])('draws at 60 Hz on a %i Hz display without drift', (refresh) => {
  const gate = new FrameGate();
  let frames = 0;
  for (let i = 0; i < refresh * 10; i++) if (gate.ready(100 + i * 1000 / refresh)) frames++;
  expect(frames).toBe(600);
});

it('renders immediately after a long gap without a burst of catch-up frames', () => {
  const gate = new FrameGate();
  expect(gate.ready(100)).toBe(true);
  expect(gate.ready(105)).toBe(false);
  expect(gate.ready(5000)).toBe(true);
  expect(gate.ready(5001)).toBe(false);
  expect(gate.ready(5000 + 1000 / 60)).toBe(true);
});

it.each([59.94, 60, 60.05, 120])('draws evenly on a %d Hz screen whose frame times are whole milliseconds', (refresh) => {
  for (let phase = 0; phase < 1; phase += 0.05) {
    const gate = new FrameGate(), drawn: number[] = [];
    for (let i = 0; i < refresh * 10; i++) { const t = 100 + phase + i * 1000 / refresh; if (gate.ready(Math.floor(t))) drawn.push(t); }
    expect(drawn.length).toBeGreaterThanOrEqual(599); expect(drawn.length).toBeLessThanOrEqual(601);
    expect(drawn.filter((t, i) => i && t - drawn[i - 1] > 20).length).toBeLessThanOrEqual(1); // (60.05 Hz: one refresh more than 60 a second needs, now and then)
  }
});
