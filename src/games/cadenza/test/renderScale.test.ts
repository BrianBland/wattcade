import { describe, expect, it } from 'vitest';
import { advanceScale, initialScale, MIN_SCALE } from '../render/renderScale';

const run = (st: ReturnType<typeof initialScale>, dt: number, s: number, max: number) => { for (let t = 0; t < s; t += dt) st = advanceScale(st, dt, max); return st; };

describe('adaptive render scale', () => {
  it('holds the ceiling at full frame rate (60 and 120 Hz)', () => {
    expect(run(initialScale(1.25), 1 / 60, 30, 1.25).scale).toBe(1.25);
    expect(run(initialScale(1.25), 1 / 120, 30, 1.25).scale).toBe(1.25);
  });
  it('drops when frames run slow, never below the floor, and climbs back once fast again', () => {
    const slow = run(initialScale(1.25), 1 / 30, 8, 1.25);
    expect(slow.scale).toBeLessThan(1);
    expect(run(slow, 1 / 20, 60, 1.25).scale).toBeGreaterThanOrEqual(MIN_SCALE);
    const back = run(slow, 1 / 60, 120, 1.25);
    expect(back.scale).toBe(1.25);
  });
  it('ignores a lone hitch (GC, a hidden tab coming back)', () => {
    let st = run(initialScale(1), 1 / 60, 5, 1);
    st = advanceScale(st, 0.1, 1);
    expect(run(st, 1 / 60, 3, 1).scale).toBe(1);
  });
  it('follows a lowered ceiling at once', () => {
    expect(advanceScale(initialScale(1.5), 1 / 60, 1).scale).toBe(1);
  });
  it('settles instead of flickering on a device that holds 60 only at the lower scale', () => {
    // vsync-quantised frames: a fifth of them miss above scale 1.0, none at or below it
    let st = initialScale(1.25), early = 0, late = 0, n = 0;
    for (let t = 0; t < 600; t += 1 / 60) {
      const miss = st.scale > 1.0 && n++ % 5 === 0;
      const next = advanceScale(st, miss ? 1 / 30 : 1 / 60, 1.25);
      if (next.scale !== st.scale) { if (t < 300) early++; else late++; }
      st = next;
    }
    expect(early).toBeGreaterThan(0); // positive baseline: it did drop (and probe)
    expect(late).toBeLessThanOrEqual(3); // the second five minutes: at most one probe, not a flicker every ~12 s
  });
});
