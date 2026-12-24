import { expect, it } from 'vitest';
import { balance } from './shards';

const files = Array.from({ length: 97 }, (_, i) => `src/a${i}.test.ts`);
const ms = (p: string) => { const n = Number(p.match(/\d+/)![0]); return n % 5 ? 100 * n : undefined; };   // some have no time

it('puts every file on exactly one machine, however the list is ordered', () => {
  for (const count of [1, 2, 6, 200]) {
    const shards = balance(files, count, ms);
    expect(shards).toHaveLength(count);
    expect(shards.flat().sort()).toEqual([...files].sort());
    expect(balance([...files].reverse(), count, ms)).toEqual(shards);   // the machines agree on the split
  }
});
it('evens out the time, and a very long file gets a machine nearly to itself', () => {
  const sum = (s: string[]) => s.reduce((a, p) => a + (ms(p) ?? 0), 0), load = balance(files, 6, ms).map(sum);
  expect(Math.max(...load) / Math.min(...load)).toBeLessThan(1.1);
  const long = (p: string) => (p === files[3] ? 60_000 : 1000), shards = balance(files.slice(0, 40), 2, long);
  expect(shards.find((s) => s.includes(files[3]))!.length).toBeLessThan(10);
});
