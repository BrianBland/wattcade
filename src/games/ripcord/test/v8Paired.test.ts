import { describe, expect, it } from 'vitest';
import { LONG, ride } from './v8Ride';

// Boosting has to pay, whatever the seed: the same twenty-minute rides (five seeds, a pilot that boosts, one that
// plays the demand, and nobody touching the hand) compared every way that matters. Each ride runs once.
type Pilot = 'boost' | 'demand' | 'none';
const SEEDS = [1, 2, 3, 4, 5];
const ridden = new Map<string, { flow: number; sum: Record<string, number | string> }>();
function paired(pilot: Pilot, seed: number, erg = false) {
  const key = [pilot, seed, erg].join();
  let r = ridden.get(key);
  if (!r) {
    // Flow: metres ÷ free run, averaged over the ride's districts (gates are too coarse for a few 20-minute rides).
    const by = new Map<number, number>();
    const { rec } = ride({ minutes: 20, seed, erg, curve: true, every: 15, ...(pilot === 'none' ? {} : { autopilot: pilot }) }, (s) => {
      const g = s.v8!.gate;
      if (g) by.set(g.district, g.flow);
    });
    ridden.set(key, (r = { flow: mean([...by.values()]), sum: rec.gameSummary }));
  }
  return r;
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a: number[]) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
const part = (v: number | string) => String(v).split('/').map(Number);

describe('RIPCORD v8 paired rides', () => {
  it('the boost rider runs farther than the demand rider, by more than the seed spread', () => {
    const [boost, demand, none] = (['boost', 'demand', 'none'] as const).map((p) => SEEDS.map((seed) => paired(p, seed).flow));
    expect(mean(boost) - mean(demand)).toBeGreaterThan(Math.max(sd(boost), sd(demand)));
    expect(mean(demand) - mean(none)).toBeGreaterThan(Math.max(sd(demand), sd(none)));
  }, LONG);

  it('boost strips more of the War Temple than demand, by more than the seed spread', () => {
    const [boost, demand] = (['boost', 'demand'] as const).map((p) =>
      SEEDS.map((seed) => {
        const { sum } = paired(p, seed);
        const [g, gm] = part(sum.gates), [k, km] = part(sum.plates);
        return (g + k) / (gm + km) + (sum.ending === 'Fallen' ? 1 : sum.ending === 'Crippled' ? 0.5 : 0);
      }),
    );
    expect(mean(boost) - mean(demand)).toBeGreaterThan(Math.max(sd(boost), sd(demand)));
  }, LONG);

  it('a no-press ride never fells the War Temple: a lucky dealt hand may break one plate, most break none', () => {
    const plates = SEEDS.map((seed) => {
      const { sum } = paired('none', seed);
      const [n] = part(sum.plates);
      expect(sum.ending).toBe(n ? 'Crippled' : 'Whole');
      return n;
    });
    expect(Math.max(...plates)).toBeLessThanOrEqual(1);
    expect(plates.filter((n) => !n).length).toBeGreaterThanOrEqual(4);
  }, LONG);

  it('ERG-only endings match resistance within one gate (boost and demand)', () => {
    for (const pilot of ['boost', 'demand'] as const)
      for (const seed of [2, 5]) {
        const [res] = part(paired(pilot, seed).sum.gates), [erg] = part(paired(pilot, seed, true).sum.gates);
        expect(Math.abs(res - erg), pilot + ' seed ' + seed).toBeLessThanOrEqual(1);
      }
  }, LONG);
});
