// On a slow line one run of downloads lasts for minutes. It has to follow the rider, not fetch what they have already heard.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { RollingQueue, estimatedAnalysis } from '../online/rolling';
import { MixEngine } from '../player/engine';

let engine: MixEngine;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { engine.dispose(); vi.useRealTimers(); });

/** Two songs from a server that sends one 30 s piece at a time and needs `pieceS` for each; the ride starts with 120 s ready. */
async function ride(pieceS: number) {
  const ctx = fakeAudioContext(), source = ctx.createBufferSource, asked: string[] = [];
  ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
  let line: Promise<void> = Promise.resolve(), fast = true;
  const item = (id: string, durationS: number) => ({ id, title: '', artist: '', analysis: estimatedAnalysis(durationS) });
  const queue = new RollingQueue([item('a', 310), item('b', 400)], 'crossfade', 180, async (index, start, duration) => {
    asked.push(`${index}:${start}`);
    if (!fast) await (line = line.then(() => new Promise<void>((r) => { setTimeout(r, pieceS * 1000); })));
    return { buffer: { duration } as AudioBuffer, analysis: estimatedAnalysis(duration) };
  }, 2);
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => { throw new Error('streams only'); } });
  engine.load(queue.plan, queue);
  await engine.start(); fast = false;
  /** Rides on, half a second at a time, and says in which states. */
  const on = async (seconds: number, each?: () => void) => {
    const states = new Set<string>();
    for (let t = 0; t < seconds; t += 0.5) { ctx.currentTime += 0.5; await vi.advanceTimersByTimeAsync(500); states.add(engine.getState()); each?.(); }
    return [...states];
  };
  return { asked, queue, on };
}

it('asks for no piece twice and never stops when a piece takes 24 of its 30 seconds', async () => {
  const { asked, on } = await ride(24);
  expect(await on(560)).toEqual(['playing']);
  expect(asked.length).toBeGreaterThan(20);
  expect(new Set(asked).size).toBe(asked.length);
});

it('fetches a played piece again when the rider seeks back to it', async () => {
  const { asked, on } = await ride(24);
  await on(100);
  expect(asked.filter((k) => k === '0:0')).toHaveLength(1);
  engine.seek(5); await on(240);
  expect(asked.filter((k) => k === '0:0')).toHaveLength(2);
  expect(engine.getState()).toBe('playing');
  expect(engine.positionS()).toBeGreaterThan(5);
});

it('changes nothing within 3 seconds of the rider when music arrives', async () => {
  const { queue, on } = await ride(24);
  let revision = queue.timeline.revision, arrivals = 0;
  await on(300, () => {
    if (queue.timeline.revision === revision) return;
    revision = queue.timeline.revision; arrivals++;
    expect(queue.timeline.frozenUntilS).toBeGreaterThan(engine.positionS()! + 2);
  });
  expect(arrivals).toBeGreaterThan(8);
});
