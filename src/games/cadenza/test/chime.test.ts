import { describe, expect, it } from 'vitest';
import { camelotTonic, chimeRatio } from '../render/chime';

describe('in-key pickup chimes', () => {
  it('reads Camelot keys', () => {
    expect(camelotTonic('8B')).toEqual({ pc: 0, minor: false }); // C major
    expect(camelotTonic('8A')).toEqual({ pc: 9, minor: true });  // A minor
    expect(camelotTonic('5A')).toEqual({ pc: 0, minor: true });  // C minor
    expect(camelotTonic('9B')).toEqual({ pc: 7, minor: false }); // G major
    expect(camelotTonic('12b')).toEqual({ pc: 4, minor: false }); // E major
    expect(camelotTonic('')).toBeNull(); expect(camelotTonic('13A')).toBeNull(); expect(camelotTonic(undefined)).toBeNull();
  });
  it('C major (and no key) climbs the C major pentatonic, as the chimes always did', () => {
    const c = [0, 1, 2, 3, 4].map((i) => chimeRatio(i, '8B'));
    expect(c.map((r) => Math.round(12 * Math.log2(r)))).toEqual([0, 2, 4, 7, 9]);
    expect([0, 1, 2, 3, 4].map((i) => chimeRatio(i))).toEqual(c);
  });
  it('every step lands on a note of the song key, within the chime register', () => {
    for (const key of ['1A', '3B', '6A', '11B', '7A']) {
      const k = camelotTonic(key)!, scale = k.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
      for (let i = 0; i < 12; i++) {
        const semis = Math.round(12 * Math.log2(chimeRatio(i, key)));
        expect(scale).toContain((((semis - k.pc) % 12) + 12) % 12);
        expect(Math.abs(semis)).toBeLessThanOrEqual(16);
      }
    }
  });
});
