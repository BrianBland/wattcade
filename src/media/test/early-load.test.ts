import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { MixEngine } from '../player/engine';
import { estimatedAnalysis, RollingQueue } from '../online/rolling';

let engine: MixEngine;
beforeEach(() => {
  vi.useFakeTimers();
  const ctx = fakeAudioContext(), source = ctx.createBufferSource;
  ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => '' });
});
afterEach(() => { engine.dispose(); vi.useRealTimers(); });

/** A 50 min online mix whose pieces take 5 s each; `pieces` are the starts asked for, `running` those still downloading. */
function mix() {
  const pieces: number[] = [], running = new Set<number>();
  const queue = new RollingQueue([{ id: 'stream', title: '', artist: '', analysis: estimatedAnalysis(3000) }], 'continuous', 180, async (_, start, duration, signal) => {
    pieces.push(start); running.add(start);
    await new Promise<void>((done, fail) => { setTimeout(done, 5000); signal.addEventListener('abort', () => fail(new Error('aborted'))); }).finally(() => running.delete(start));
    return { buffer: { duration } as AudioBuffer, analysis: estimatedAnalysis(duration) };
  }, 2);
  return { queue, pieces, running, load: () => { engine.load(queue.plan, queue); engine.preload(); }, held: () => queue.debug().windows };
}

it('the game takes over the downloads that began at Start: same pieces, same order, none twice', async () => {
  const m = mix(); m.load();
  await vi.advanceTimersByTimeAsync(7000); // two pieces are in, two on their way when the game comes up
  m.load();
  await vi.advanceTimersByTimeAsync(3000);
  expect(m.pieces).toEqual([0, 28, 58, 88]);
  await engine.start();
  expect(engine.getState()).toBe('playing');
  await vi.advanceTimersByTimeAsync(5200);
  expect(m.pieces).toEqual([0, 28, 58, 88, 118, 148]);
});

it('waiting before the game never downloads more than the opening', async () => {
  const m = mix(); m.load();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(m.pieces).toEqual([0, 28, 58, 88]);
});

it('leaving stops the running downloads, starts no more and lets the audio go', async () => {
  const m = mix(); m.load();
  await vi.advanceTimersByTimeAsync(7000);
  expect([m.running.size, m.held()]).toEqual([2, 2]);
  engine.stop(); await vi.advanceTimersByTimeAsync(600_000);
  expect([m.running.size, m.held(), m.pieces.length]).toEqual([0, 0, 4]);
});

it('another mix replaces the first one, audio and downloads', async () => {
  const a = mix(), b = mix(); a.load(); await vi.advanceTimersByTimeAsync(7000);
  b.load(); await vi.advanceTimersByTimeAsync(600_000);
  expect([a.running.size, a.held(), a.pieces.length]).toEqual([0, 0, 4]);
  expect(b.pieces).toEqual([0, 28, 58, 88]);
});

it('a restart still begins afresh', async () => {
  const m = mix(); m.load(); await vi.advanceTimersByTimeAsync(10_100); await engine.start();
  engine.stop(); m.load(); await vi.advanceTimersByTimeAsync(10_100);
  expect(m.pieces.slice(-4)).toEqual([0, 28, 58, 88]);
});
