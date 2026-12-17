import { describe, expect, it } from 'vitest';
import { BAND_FLOOR_DB, bandGain, bandLevels, splitActive } from '../player/bandSplit';

describe('band split levels', () => {
  it('full bands are unity and the split stays bypassed', () => {
    expect(bandGain(1)).toBe(1);
    expect(splitActive([1, 1, 1])).toBe(false);
    expect(bandLevels(undefined)).toEqual([1, 1, 1]);
  });
  it('a dropped band falls to the floor, evenly in dB, and switches the split on', () => {
    expect(20 * Math.log10(bandGain(0))).toBeCloseTo(BAND_FLOOR_DB, 6);
    expect(20 * Math.log10(bandGain(0.5))).toBeCloseTo(BAND_FLOOR_DB / 2, 6);
    expect(splitActive([1, 0.4, 1])).toBe(true);
  });
  it('bad input never silences the music', () => {
    expect(bandLevels([NaN, 2, -1])).toEqual([1, 1, 0]);
    expect(bandLevels([0.5, 0.5])).toEqual([1, 1, 1]);
    expect(bandGain(Number.NaN)).toBe(1);
  });
});
