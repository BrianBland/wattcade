import { describe, expect, it } from 'vitest';
import { LEVEL_0, narrowed } from '../sim/level';
import { GROUND_STYLES, generateLevel } from '../sim/generator';
import { decks } from '../render/ground/deck';

describe('bridge decks', () => {
  it('a ring level puts the later pass on the deck and the earlier one under it', () => {
    for (const seed of [1, 2, 3]) {
      const level = generateLevel(seed, { style: 'ring', iterations: 200 }).level, ds = decks(level);
      expect(ds.length).toBe(level.bridges?.length ?? 0);
      for (const d of ds) {
        expect(d.under[1]).toBeLessThan(d.over[0]);
        expect(d.line.length).toBeGreaterThan(10);
      }
    }
    expect(decks(LEVEL_0)).toEqual([]);
  }, 60_000);
});
