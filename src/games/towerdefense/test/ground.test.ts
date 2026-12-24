import { describe, expect, it } from 'vitest';
import { LEVEL_0, levelGeometry, narrowed } from '../sim/level';
import { GROUND_STYLES, generateLevel } from '../sim/generator';
import { decks, onDeck, underDeck } from '../render/ground/deck';

describe('bridge decks', () => {
  it('a ring level puts the later pass on the deck and the earlier one under it', () => {
    for (const seed of [1, 2, 3]) {
      const level = generateLevel(seed, { style: 'ring', iterations: 200 }).level, ds = decks(level), geo = levelGeometry(level);
      expect(ds.length).toBe(level.bridges?.length ?? 0);
      for (const d of ds) {
        expect(d.under[1]).toBeLessThan(d.over[0]);
        expect(underDeck(ds, (d.under[0] + d.under[1]) / 2)).toBe(true);
        expect(underDeck(ds, (d.over[0] + d.over[1]) / 2)).toBe(false);
        const p = geo.roadAt((d.under[0] + d.under[1]) / 2);
        expect(onDeck(ds, p)).toBe(true);
        expect(d.line.length).toBeGreaterThan(10);
      }
    }
    expect(decks(LEVEL_0)).toEqual([]);
  }, 60_000);
});
