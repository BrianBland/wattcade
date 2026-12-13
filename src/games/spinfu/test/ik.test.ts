import { describe, expect, it } from 'vitest';
import { newLimbSolve, pedalPoint, segmentAngle, solveTwoBone } from '../render/ik';

/** Where a down-hanging segment of length `len` ends after rotation.x = angle. */
function tip(rootY: number, rootZ: number, angle: number, len: number) {
  return { y: rootY - Math.cos(angle) * len, z: rootZ - Math.sin(angle) * len };
}

describe('Spin-Fu pedalling IK', () => {
  it('segmentAngle swings a hanging segment onto its direction', () => {
    for (const [dy, dz] of [[-1, 0], [-0.6, 0.8], [0.3, -0.9], [0.5, 0.5]] as const) {
      const a = segmentAngle(dy, dz);
      const p = tip(0, 0, a, Math.hypot(dy, dz));
      expect(p.y).toBeCloseTo(dy, 6);
      expect(p.z).toBeCloseTo(dz, 6);
    }
  });

  it('keeps both bones at length and lands the foot on every pedal angle', () => {
    const out = newLimbSolve();
    const hipY = 0.88;
    const hipZ = -0.2;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const p = pedalPoint(0.26, -0.02, 0.19, a);
      const ankleY = p.y + 0.07;
      solveTwoBone(hipY, hipZ, ankleY, p.z, 0.44, 0.42, 1, out);
      expect(out.reached).toBe(true);
      expect(Math.hypot(out.kneeY - hipY, out.kneeZ - hipZ)).toBeCloseTo(0.44, 5);
      const knee = tip(hipY, hipZ, out.upperAngle, 0.44);
      expect(knee.y).toBeCloseTo(out.kneeY, 5);
      expect(knee.z).toBeCloseTo(out.kneeZ, 5);
      const foot = tip(out.kneeY, out.kneeZ, out.lowerAngle, 0.42);
      expect(foot.y).toBeCloseTo(ankleY, 4);
      expect(foot.z).toBeCloseTo(p.z, 4);
      // Knees always bend forward of the hip-to-ankle line, like a real rider.
      const lineZ = hipZ + ((out.kneeY - hipY) / (ankleY - hipY)) * (p.z - hipZ);
      expect(out.kneeZ).toBeGreaterThan(lineZ + 0.02);
    }
  });

  it('elbows bend backward and the chain stretches straight when out of reach', () => {
    const out = newLimbSolve();
    solveTwoBone(1.36, 0.12, 0.9, 0.55, 0.34, 0.34, -1, out);
    expect(out.reached).toBe(true);
    // Elbow sits below the shoulder-to-hand line (behind a forward-down reach).
    const lineY = 1.36 + ((out.kneeZ - 0.12) / (0.55 - 0.12)) * (0.9 - 1.36);
    expect(out.kneeY).toBeLessThan(lineY);

    solveTwoBone(0, 0, -5, 0, 0.4, 0.4, 1, out);
    expect(out.reached).toBe(false);
    expect(Math.abs(out.upperAngle - out.lowerAngle)).toBeLessThan(0.05);
    expect(Number.isFinite(out.kneeY)).toBe(true);
  });

  it('pedals stay opposite each other on the crank circle', () => {
    const r = pedalPoint(0.26, -0.02, 0.19, 0.7);
    const l = pedalPoint(0.26, -0.02, 0.19, 0.7 + Math.PI);
    expect(r.y + l.y).toBeCloseTo(0.52, 6);
    expect(r.z + l.z).toBeCloseTo(-0.04, 6);
  });
});
