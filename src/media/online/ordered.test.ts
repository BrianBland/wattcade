import { expect, it } from 'vitest';
import { orderedPipeline } from './ordered';

it('fetches ahead while analysis is blocked, but bounds retained results and commits in order', async () => {
  let next = 0;
  const fetched: number[] = [], consumed: number[] = [];
  const gates: Array<() => void> = [];
  const controller = new AbortController();
  const task = orderedPipeline({ next: () => next < 6 ? { id: next++ } : null, concurrency: 2, signal: controller.signal,
    load: async job => { fetched.push(job.id); return job.id; },
    consume: async (_, value) => { await new Promise<void>(r => gates.push(r)); consumed.push(value); } });
  const flush = () => new Promise(r => setTimeout(r, 0));
  await flush();
  expect(fetched).toEqual([0, 1, 2]); expect(consumed).toEqual([]);
  await flush(); expect(fetched).toHaveLength(3); // two ahead + one being analyzed, no unbounded prefetch
  for (let i = 0; i < 6; i++) { gates[i](); await flush(); }
  await task; expect(consumed).toEqual([0, 1, 2, 3, 4, 5]);
});
