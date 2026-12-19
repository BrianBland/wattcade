import { describe, expect, it } from 'vitest';
import { weightFor } from '../sim/game';
import type { FxKind } from '../sim/types';
import { HOLD, JuiceCamera, juiceFrame, weightOf, type JuiceFx } from '../render/juice';
import { CUT } from '../render/rite/afterimage';
import { ripBurstAt } from '../render/rite/chain';

const fx = (kind: string, at: number, power = 1, extra: Partial<JuiceFx> = {}): JuiceFx => ({ id: at * 1000, at, kind, power, ...extra });

describe('ripcord juice', () => {
  it('the sim weighs effects the way the renderer used to derive them', () => {
    const kinds: FxKind[] = ['kill', 'slash', 'spell', 'rip', 'shadow', 'boss', 'break', 'knock', 'detonate', 'tithe'];
    let heavy = 0;
    for (const kind of kinds)
      for (const power of [1, 2, 5, 12])
        for (const foe of [undefined, 'brute'] as const) {
          const w = weightFor(kind, power, foe);
          if (w >= 2) heavy++;
          expect(w).toBe(weightOf(fx(kind, 0, power, { foe })));
        }
    expect(heavy).toBeGreaterThan(0);
  });
  it('derives weights from today’s effects and prefers the sim’s weight', () => {
    expect(weightOf(fx('kill', 0, 1))).toBe(1);
    expect(weightOf(fx('kill', 0, 2))).toBe(2);
    expect(weightOf(fx('kill', 0, 1, { foe: 'brute' }))).toBe(2);
    expect(weightOf(fx('shadow', 0, 3))).toBe(3);
    expect(weightOf(fx('rip', 0, 4))).toBe(2);
    expect(weightOf(fx('rip', 0, 24))).toBe(3);
    expect(weightOf(fx('slash', 0, 2))).toBe(0);
    expect(weightOf(fx('slash', 0, 2, { weight: 3 }))).toBe(3);
    expect(weightOf(fx('kill', 0, 2, { weight: 0 }))).toBe(2); // today's sim sends 0: derive
  });

  it('holds and shakes on a heavy hit at full motion', () => {
    const s = { t: 10.03, fx: [fx('kill', 10, 2)] };
    const j = juiceFrame(s, 1);
    expect(j.hold).toBeCloseTo(0.03, 5);
    expect(Math.hypot(j.dx, j.dy)).toBeGreaterThan(0);
    expect(j.flash).toBe(0);
    // The hold ends after 45 ms and the shake decays.
    const later = juiceFrame({ ...s, t: 10 + HOLD[2] + 0.01 }, 1);
    expect(later.hold).toBe(0);
    expect(juiceFrame({ ...s, t: 11 }, 1)).toEqual({ dx: 0, dy: 0, hold: 0, flash: 0 });
  });

  it('flashes for one frame on a weight-3 impact (the boss bursting after its crack-up)', () => {
    const burst = fx('boss', 5, 6);
    expect(juiceFrame({ t: 5.5, fx: [burst] }, 1).flash).toBe(0);
    const hit = juiceFrame({ t: 5 + 1.2 + 0.01, fx: [burst] }, 1);
    expect(hit.flash).toBe(1);
    expect(hit.hold).toBeGreaterThan(0);
    expect(juiceFrame({ t: 5 + 1.2 + 0.05, fx: [burst] }, 1).flash).toBe(0);
  });

  it("the sacrifice holds and shakes on the Afterimage's split but never flashes the ink-dark world white", () => {
    const cast = fx('shadow', 5, 3);
    const hit = juiceFrame({ t: 5 + CUT + 0.01, fx: [cast] }, 1);
    expect(hit.hold).toBeGreaterThan(0);
    expect(Math.hypot(hit.dx, hit.dy)).toBeGreaterThan(0);
    expect(hit.flash).toBe(0);
  });

  it("a Rip's detonations shake as its chain reaches each one", () => {
    const last = { ...fx('detonate', 3, 5), order: 4, weight: 3 };
    expect(juiceFrame({ t: 3.05, fx: [last] }, 1).flash).toBe(0);
    expect(juiceFrame({ t: ripBurstAt(3, 4) + 0.01, fx: [last] }, 1).flash).toBe(1);
  });

  it('stacks trauma: two heavy hits shake harder than one', () => {
    const one = juiceFrame({ t: 2.1, fx: [fx('kill', 2, 2)] }, 1);
    const two = juiceFrame({ t: 2.1, fx: [fx('kill', 1.98, 2), fx('kill', 2, 2)] }, 1);
    const amp = (j: { dx: number; dy: number }) => Math.max(Math.abs(j.dx), Math.abs(j.dy));
    expect(amp(two)).toBeGreaterThan(amp(one));
  });

  it('motion 0 gives no offset, no hold and no flash', () => {
    const s = { t: 5.26, fx: [fx('shadow', 5, 3), fx('kill', 5.25, 2), fx('boss', 4.06, 6)] };
    expect(juiceFrame(s, 1).flash).toBe(1); // positive baseline
    expect(juiceFrame(s, 0)).toEqual({ dx: 0, dy: 0, hold: 0, flash: 0 });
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
