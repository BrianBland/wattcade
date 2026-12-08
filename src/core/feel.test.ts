import { describe, expect, it } from 'vitest';
import { testProfile } from './testProfile';
import { createHitstop, createSpring, createTrauma, damp, fastCadence, isReducedMotion, motionScale, volumePreservingXZ } from './feel';
import { canObserve, DEFAULT_CALIB, levelForTarget, observeK, priorK } from './resistanceCal';

describe('core/feel primitives', () => {
  it('resolves per-profile reducedMotion, OS prefers-reduced-motion, and motionScale cleanly', () => {
    const off = testProfile();
    const on = { ...off, settings: { ...off.settings, reducedMotion: true } };
    expect(isReducedMotion(off)).toBe(false);
    expect(motionScale(off)).toBe(1);
    expect(isReducedMotion(on)).toBe(true);
    expect(motionScale(on)).toBe(0);

    const prev = (globalThis as { matchMedia?: unknown }).matchMedia;
    (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: true });
    try {
      expect(isReducedMotion(off)).toBe(true);
      expect(motionScale(off)).toBe(0);
    } finally {
      if (prev === undefined) delete (globalThis as { matchMedia?: unknown }).matchMedia;
      else (globalThis as { matchMedia?: unknown }).matchMedia = prev;
    }
  });

  it('ticks hitstop cleanly and returns true only while frozen', () => {
    const hs = createHitstop();
    expect(hs.tick(0.03)).toBe(false);
    hs.trigger(0.05);
    expect(hs.tick(0.03)).toBe(true);
    expect(hs.remaining()).toBeCloseTo(0.02, 5);
    expect(hs.tick(0.03)).toBe(true);
    expect(hs.remaining()).toBe(0);
    expect(hs.tick(0.03)).toBe(false);
  });

  it('computes quadratic trauma shake and decays monotonically to 0', () => {
    const tr = createTrauma(2.0);
    tr.add(0.5);
    expect(tr.intensity()).toBeCloseTo(0.25, 5);
    expect(tr.intensity(0)).toBe(0);
    const active = tr.offset(1.25, 1);
    expect(Math.hypot(active.x, active.y, active.z)).toBeGreaterThan(0.05);
    expect(tr.offset(1.25, 1)).toEqual(active); // deterministic
    expect(tr.offset(1.25, 0)).toEqual({ x: 0, y: 0, z: 0 }); // suppressed when motionScale = 0
    tr.add(0.8);
    expect(tr.trauma()).toBe(1);
    expect(tr.intensity()).toBe(1);
    tr.tick(0.6);
    expect(tr.trauma()).toBe(0);
  });

  it('overshoots and settles an underdamped squash-and-stretch spring while preserving volume', () => {
    const sp = createSpring();
    sp.squashTo(0.6, 1.5);
    expect(volumePreservingXZ(0.6) ** 2 * 0.6).toBeCloseTo(1, 5);
    let peakedAboveOne = false;
    for (let i = 0; i < 60; i++) {
      const v = sp.step(1 / 30);
      if (v > 1.04) peakedAboveOne = true;
    }
    expect(peakedAboveOne).toBe(true);
    expect(sp.value).toBeCloseTo(1, 1);
  });

  it('damp() is frame-rate independent across 60 Hz and 20 Hz steps', () => {
    let at60 = 0;
    for (let i = 0; i < 60; i++) at60 = damp(at60, 10, 4, 1 / 60);
    let at20 = 0;
    for (let i = 0; i < 20; i++) at20 = damp(at20, 10, 4, 1 / 20);
    expect(at60).toBeGreaterThan(9.5);
    expect(at60).toBeCloseTo(at20, 6);
    expect(damp(5, 10, 4, 0)).toBe(5);
  });

  it('fastCadence() tracks sprints quickly while bridging single-packet zero dips', () => {
    let c = 75;
    for (let i = 0; i < 30; i++) c = fastCadence(c, 100, 1 / 30, 0.35);
    expect(c).toBeGreaterThan(97); // reaches >97 RPM within 1 s
    const afterDip = fastCadence(c, 0, 1 / 30, 0.35);
    expect(afterDip).toBeGreaterThan(85); // single dropped packet does not tank cadence
  });
});

describe('core/resistanceCal shared FTMS learner', () => {
  it('converges toward a trainer calibration factor and yields higher resistance for low-RPM high-FTP targets', () => {
    const k0 = priorK(DEFAULT_CALIB);
    expect(canObserve(25, 85, 0.8, 4.0)).toBe(true);
    expect(canObserve(25, 30, 0.8, 4.0)).toBe(false);
    let k = k0;
    for (let i = 0; i < 40; i++) {
      k = observeK(k, k0, 20, 85, 0.95, 1, DEFAULT_CALIB);
    }
    expect(k).toBeGreaterThan(k0);
    const fastLight = levelForTarget(0.75, 105, k, [6, 35]);
    const slowHeavy = levelForTarget(1.05, 65, k, [25, 80]);
    expect(slowHeavy).toBeGreaterThan(fastLight + 10);
  });
});
