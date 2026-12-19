import { describe, it, expect } from 'vitest';
import { godBox, mix } from '../render/scenes/god';
import { crashKind, CRASH_S } from '../render/scenes/crash';
import { lookOf, outdoor, rideProgress, pieceProgress, districtTint } from '../render/scene';

describe('ripcord scenery', () => {
  it('lays the dead god on the horizon, growing as the ride goes on', () => {
    for (const [W, hz] of [
      [1060, 413],
      [737, 900],
    ]) {
      const far = godBox(W, hz, 100, 0),
        close = godBox(W, hz, 100, 1);
      expect(close.w).toBeGreaterThan(far.w * 1.3);
      expect(close.h).toBeGreaterThan(far.h);
      for (const b of [far, close]) {
        // the whole skeleton fits under the header, above the horizon and on screen
        expect(b.base - b.h).toBeGreaterThan(100);
        expect(b.base).toBeLessThan(hz);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(W);
      }
    }
  });

  it('shows the god only under open sky', () => {
    expect(outdoor('bellyard')).toBe(true);
    expect(outdoor('escape')).toBe(true);
    expect(outdoor('mirror')).toBe(false);
    expect(outdoor('organ')).toBe(false);
  });

  it('measures ride and piece progress defensively', () => {
    expect(rideProgress({ stage: { index: 0, count: 12 } })).toBe(0);
    expect(rideProgress({ stage: { index: 11, count: 12 } })).toBe(1);
    expect(rideProgress({ stage: { index: 3, count: 1 } })).toBe(0);
    const stage = { len: 60 };
    expect(pieceProgress({ sec: 30, stage })).toBeCloseTo(0.5);
    expect(pieceProgress({ sec: 30, stage, objective: null })).toBeCloseTo(0.5);
    expect(pieceProgress({ sec: 30, stage, objective: { progress: 0.9 } })).toBeCloseTo(0.9);
    expect(pieceProgress({ sec: 30, stage, objective: { progress: NaN } })).toBeCloseTo(0.5);
  });

  it('gives newer themes a borrowed look and every piece a way in', () => {
    expect(lookOf('bellyard')).toBe(0);
    expect(lookOf('organ')).toBe(lookOf('archbishop'));
    expect(lookOf('counterweight')).toBe(lookOf('kennel'));
    expect(crashKind('counterweight')).toBe('doors');
    expect(crashKind('mirror')).toBe('glass');
    expect(crashKind('kennel')).toBe('wall');
    expect(CRASH_S).toBeLessThan(2);
  });

  it('tints districts from the strip and falls back to Bell Yard dusk', () => {
    const dusk = districtTint({ stage: { districtName: 'Clockwork cathedral' } });
    expect(districtTint({ stage: {} })).toEqual(dusk);
    expect(districtTint({ stage: { districtName: 'Kennel Line' } })).not.toEqual(dusk);
    expect(districtTint({ stage: { districtName: 'Foundry' } }).haze).not.toBe(dusk.haze);
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
