import { describe, expect, it } from 'vitest';
import { weightFor } from '../sim/game';
import type { FxKind } from '../sim/types';
import { HOLD, JuiceCamera, juiceFrame, type JuiceFx } from '../render/juice';
import { SPLIT } from '../render/rite/afterimage';
import { ripBurstAt } from '../render/rite/chain';

const fx = (kind: FxKind, at: number, power = 1): JuiceFx => ({ id: at * 1000, at, kind, power, weight: weightFor(kind, power) });

describe('ripcord juice', () => {
  it('weighs effects by kind, power and foe', () => {
    const w = (k: FxKind, p: number, foe?: 'brute') => weightFor(k, p, foe);
    expect([w('kill', 1), w('kill', 2), w('kill', 1, 'brute'), w('rip', 4), w('rip', 24), w('shadow', 3), w('slash', 2)]).toEqual([1, 2, 2, 2, 3, 3, 0]);
  });

  it('holds and shakes on a heavy hit at full motion', () => {
    const s = { t: 10.03, fx: [fx('kill', 10, 2)] };
    const j = juiceFrame(s, 1);
    expect(j.hold).toBeCloseTo(0.03, 5);
    expect(Math.hypot(j.dx, j.dy)).toBeGreaterThan(0);
    // The hold ends after 45 ms and the shake decays.
    const later = juiceFrame({ ...s, t: 10 + HOLD[2] + 0.01 }, 1);
    expect(later.hold).toBe(0);
    expect(juiceFrame({ ...s, t: 11 }, 1)).toEqual({ dx: 0, dy: 0, hold: 0 });
  });

  it('holds on a weight-3 impact when it lands (the boss bursting after its crack-up), with no screen flash', () => {
    const burst = fx('boss', 5, 6);
    expect(juiceFrame({ t: 5.5, fx: [burst] }, 1).hold).toBe(0);
    const hit = juiceFrame({ t: 5 + 1.2 + 0.01, fx: [burst] }, 1);
    expect(hit.hold).toBeGreaterThan(0);
    expect(Object.keys(hit).sort()).toEqual(['dx', 'dy', 'hold']);
  });

  it("the sacrifice holds and shakes on the Afterimage's split", () => {
    const cast = fx('shadow', 5, 3);
    const hit = juiceFrame({ t: 5 + SPLIT + 0.01, fx: [cast] }, 1);
    expect(hit.hold).toBeGreaterThan(0);
    expect(Math.hypot(hit.dx, hit.dy)).toBeGreaterThan(0);
  });

  it("a Rip's detonations hold as its chain reaches each one", () => {
    const last = { ...fx('detonate', 3, 5), order: 4, weight: 3 };
    expect(juiceFrame({ t: 3.05, fx: [last] }, 1).hold).toBe(0);
    expect(juiceFrame({ t: ripBurstAt(3, 4) + 0.01, fx: [last] }, 1).hold).toBeGreaterThan(0);
  });

  it('stacks trauma: two heavy hits shake harder than one', () => {
    const one = juiceFrame({ t: 2.1, fx: [fx('kill', 2, 2)] }, 1);
    const two = juiceFrame({ t: 2.1, fx: [fx('kill', 1.98, 2), fx('kill', 2, 2)] }, 1);
    const amp = (j: { dx: number; dy: number }) => Math.max(Math.abs(j.dx), Math.abs(j.dy));
    expect(amp(two)).toBeGreaterThan(amp(one));
  });

  it('motion 0 gives no offset and no hold', () => {
    const s = { t: 5.26, fx: [fx('shadow', 5, 3), fx('kill', 5.25, 2), fx('boss', 4.06, 6)] };
    expect(juiceFrame(s, 1).hold).toBeGreaterThan(0); // positive baseline
    expect(juiceFrame(s, 0)).toEqual({ dx: 0, dy: 0, hold: 0 });
  });

  it('the live camera freezes instantly and catches up smoothly', () => {
    const cam = new JuiceCamera();
    const f = [fx('boss', 0, 6)];
    const a = cam.frame({ t: 1.25, fx: f }, 1, 100);
    expect(a.hold).toBeCloseTo(0.05, 5);
    const b = cam.frame({ t: 1.31, fx: f }, 1, 100.06);
    expect(b.hold).toBeGreaterThan(0);
    expect(b.hold).toBeLessThan(a.hold);
    let c = b;
    for (let i = 1; i < 20; i++) c = cam.frame({ t: 1.31 + i / 60, fx: f }, 1, 100.06 + i / 60);
    expect(c.hold).toBe(0);
  });
});
