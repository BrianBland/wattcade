import { describe, expect, it } from 'vitest';
import { createCameraFeel, type CameraFeelInput } from '../render/cameraFeel';

function sample(overrides: Partial<CameraFeelInput> = {}): CameraFeelInput {
  return {
    dt: 1 / 60,
    t: 12.34,
    hangar: false,
    turn: 0.06,
    dip: 4,
    fov: 3,
    tilt: 0.17,
    bar: 0.8,
    arctic: false,
    driveLevel: 'burn',
    motionScale: 1,
    shakeScale: 1,
    ...overrides,
  };
}

describe('cameraFeel impact trauma, damping parity, and reduced-motion comfort', () => {
  it('produces non-zero impact shake, roll, bar bob, and burn surge under normal motion (positive baseline)', () => {
    const cam = createCameraFeel();
    cam.impulse(0.85);
    const out = cam.step(sample());
    expect(Math.hypot(out.shakeX, out.shakeY)).toBeGreaterThan(0.5);
    expect(Math.abs(out.turnRoll)).toBeGreaterThan(0.05);
    expect(out.barBobY).toBeGreaterThan(0.2);
    expect(out.fovAdd).toBeGreaterThan(2);
    expect(out.tilt).toBeGreaterThan(0.1);
    expect(out.bloomPulse).toBeGreaterThan(0.5);
  });

  it('zeros camera shake, turn roll, bar bob, burn FOV/tilt, and bloom pulse when reducedMotion is active', () => {
    const cam = createCameraFeel();
    cam.impulse(0.9);
    const out = cam.step(sample({ motionScale: 0 }));
    expect(out.shakeX).toBe(0);
    expect(out.shakeY).toBe(0);
    expect(out.turnRoll).toBe(0);
    expect(out.barBobY).toBe(0);
    expect(out.barBobZ).toBe(0);
    expect(out.fovAdd).toBe(0);
    expect(out.tilt).toBe(0);
    expect(out.lift).toBe(0);
    expect(out.bloomPulse).toBe(0);
  });

  it('zeros impact shake when cameraShake tunable is 0 while keeping non-shake motion intact', () => {
    const cam = createCameraFeel();
    cam.impulse(0.9);
    const out = cam.step(sample({ shakeScale: 0 }));
    expect(out.shakeX).toBe(0);
    expect(out.shakeY).toBe(0);
    expect(Math.abs(out.turnRoll)).toBeGreaterThan(0.05);
  });

  it('damps frame-rate-independently between 60 Hz and 120 Hz', () => {
    const run = (fps: number) => {
      const cam = createCameraFeel();
      // Start at cruise (0), then transition to burn for 0.5 seconds.
      cam.step(sample({ dt: 1 / fps, t: 0, turn: 0, dip: 0, fov: 0, tilt: 0 }));
      let out = cam.step(sample({ dt: 1 / fps, t: 1 / fps }));
      for (let i = 2; i <= fps * 0.5; i++) out = cam.step(sample({ dt: 1 / fps, t: i / fps }));
      return out;
    };
    const a = run(60);
    const b = run(120);
    expect(a.turnRoll).toBeCloseTo(b.turnRoll, 3);
    expect(a.lift).toBeCloseTo(b.lift, 3);
    expect(a.fovAdd).toBeCloseTo(b.fovAdd, 3);
    expect(a.tilt).toBeCloseTo(b.tilt, 3);
  });
});
