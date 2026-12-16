import { describe, expect, it } from 'vitest';
import { each, finish, sliced, type Work } from './sliced';

function* pieces(log: string[]): Work<number> {
  log.push('a'); yield;
  const n: number = yield* inner(log);
  log.push('d'); yield;
  return n + 1;
}
function* inner(log: string[]): Work<number> {
  log.push('b'); yield;
  log.push('c'); yield;
  return 41;
}

describe('games/kit/sliced', () => {
  it('finish runs everything left and returns the result', () => {
    const log: string[] = [];
    expect(finish(pieces(log))).toBe(42);
    expect(log).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sliced spends the budget per frame, then waits', async () => {
    const log: string[] = [];
    let t = 0, frames = 0;
    const w = pieces(log);
    const done = await sliced((function* () { for (const _ of w) { t += 4; yield; } })(), { budgetMs: 8, now: () => t, nextFrame: async () => { frames++; } });
    expect(done).toBe(true);
    expect(log).toEqual(['a', 'b', 'c', 'd']);
    expect(frames).toBe(2); // 4 pieces of 4 ms in 8 ms frames
  });

  it('a renderer drawn mid-slice finishes the rest at once, and the slicer sees it done', async () => {
    const log: string[] = [];
    const w = pieces(log);
    let frames = 0;
    const p = sliced(w, { budgetMs: 0, nextFrame: async () => { frames++; if (frames === 1) expect(finish(w)).toBe(42); } });
    expect(await p).toBe(true);
    expect(log).toEqual(['a', 'b', 'c', 'd']); // nothing ran twice
  });

  it('stops when cancelled, leaving the rest undone', async () => {
    const log: string[] = [];
    let stop = false;
    const done = await sliced(pieces(log), { budgetMs: 0, nextFrame: async () => { stop = true; } });
    expect(done).toBe(true); // positive baseline: runs to the end without a cancel
    const log2: string[] = [];
    expect(await sliced(pieces(log2), { budgetMs: 0, cancelled: () => stop })).toBe(false);
    expect(log2).toEqual([]);
    expect(log).toEqual(['a', 'b', 'c', 'd']);
  });

  it('each yields after every item', () => {
    const seen: number[] = [];
    const w = each([5, 6, 7], (x, i) => seen.push(x * 10 + i));
    w.next();
    expect(seen).toEqual([50]);
    finish(w);
    expect(seen).toEqual([50, 61, 72]);
  });
});
