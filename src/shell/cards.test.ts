import { describe, expect, it } from 'vitest';
import { games } from '../games/registry';

const SAVES: Record<string, unknown> = {
  dungeon: { bestFloor: 7, bank: 1234, runs: 12 },
  lighthouse: { buildings: ['cottage', null, 'pier'], shipsDockedTotal: 40, stormsWeatheredTotal: 2 },
  towerdefense: { v: 4, campaign: { a: 3, b: 2, c: 0 }, endlessBest: 9 },
  starfighter: { best: 12345.6 },
  hamster: { life: 5e6, rebirths: 2 },
  watershed: { rides: 3, bestCarved: 1400, bestDelta: 900 },
  cadenza: { plays: 2, bestScore: 123456 },
  fullsend: { ver: 1, best: { quick: { golds: 3, medals: 'GGSBG', topKph: 140, longestChain: 4, rings: 2 } }, moonVisits: 1 },
  spinfu: { bestWaves: 24, bestScore: 280830, actsS2: ['dusters_bunnies', 'mallet_vending'], caughtSpecies: ['giant_boot', 'frozen_salmon'], discoveredSecrets: ['harbor_ufo'] },
};

describe('arcade card hooks', () => {
  for (const g of games) {
    it(`${g.id}: progress line`, () => {
      expect(g.progressLine?.(undefined) ?? null).toBeNull();
      const line = g.progressLine?.(SAVES[g.id]);
      expect(typeof line).toBe('string');
      expect((line as string).length).toBeGreaterThan(3);
    });
  }
  it('formats the specific lines', () => {
    const by = Object.fromEntries(games.map((g) => [g.id, g.progressLine?.(SAVES[g.id])]));
    expect(by.dungeon).toContain('Best floor 7');
    expect(by.towerdefense).toBe('2 levels · 5★ · Endless wave 9');
    expect(by.lighthouse).toBe('2 buildings · 40 ships home · 2 storms');
  });
});
