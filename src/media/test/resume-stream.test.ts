// Pausing an online mix: the rider gets the music back from what is ready, not when the next piece happens to arrive.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { RollingQueue, estimatedAnalysis } from '../online/rolling';
import { MixEngine } from '../player/engine';

let engine: MixEngine;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { engine.dispose(); vi.useRealTimers(); });

/** A 10-minute stream whose server has the first `readyS` seconds and then goes quiet; `release()` lets the rest through, `release(1)` one piece. */
async function ride(readyS: number) {
  const ctx = fakeAudioContext(), source = ctx.createBufferSource, asked: number[] = [], held: Array<() => void> = [];
  ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
  let quiet = true;
  const queue = new RollingQueue([{ id: 'stream', title: '', artist: '', analysis: estimatedAnalysis(600) }], 'continuous', 180, async (_, start, duration) => {
    asked.push(start);
    if (quiet && start + duration > readyS + 2) await new Promise<void>((r) => held.push(r));
    return { buffer: { duration, start } as unknown as AudioBuffer, analysis: estimatedAnalysis(duration) };
  }, 2);
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => { throw new Error('streams only'); } });
  engine.load(queue.plan, queue);
  await engine.start();
  const wait = async (s: number) => { for (let t = 0; t < s - 1e-9; t += 0.1) { ctx.currentTime += 0.1; await vi.advanceTimersByTimeAsync(100); } };
  /** Song second the newest piece plays at the program position, by its own start time and offset. */
  const sounding = () => {
    const s = ctx.createBufferSource.mock.results.at(-1)!.value as unknown as { buffer: { start: number }; start: ReturnType<typeof vi.fn> }, [when, offset] = s.start.mock.calls[0]!;
    return s.buffer.start + offset + (ctx.currentTime - when);
  };
  return { asked, wait, sounding, release: async (pieces?: number) => { quiet = pieces !== undefined; for (const go of held.splice(0, pieces ?? held.length)) go(); await vi.advanceTimersByTimeAsync(0); } };
}

it('plays on at once from the music that is ready while the next piece is still downloading', async () => {
  const { asked, wait, sounding, release } = await ride(180);
  await wait(10.1);
  expect(asked).toEqual([0, 28, 58, 88, 118, 148, 178]); // the last one never answers
  engine.pause(); const p = engine.positionS()!;
  await wait(5);
  engine.resume(); await wait(0.1);
  expect(engine.getState()).toBe('playing');
  await wait(1);
  expect(engine.positionS()).toBeCloseTo(p + 1); // 0.1 s of headroom before the first sample
  expect(sounding()).toBeCloseTo(p + 1);
  await release(); await wait(1);
  expect(engine.getState()).toBe('playing');
  expect(new Set(asked).size).toBe(asked.length);
});

it('goes on with 90 seconds ready if it was playing, but a ride that was already waiting still waits for 120', async () => {
  const { wait, release } = await ride(120);
  await wait(20); // 100 s ready
  engine.pause(); engine.resume(); await wait(0.1);
  expect(engine.getState()).toBe('playing');
  await wait(12);
  expect(engine.getState()).toBe('buffering');
  engine.pause(); engine.resume(); await wait(5);
  expect(engine.getState()).toBe('starting'); // the screen says "Buffering music…"
  await release(1); await wait(0.2); // just short of 120 s
  expect(engine.bufferProgress()!.readyS).toBeGreaterThan(110);
  engine.pause(); engine.resume(); await wait(5);
  expect(engine.getState()).toBe('starting');
  await release(); await wait(0.1);
  expect(engine.getState()).toBe('playing');
});

it('stays where it is through quick pauses, and a pause or stop right after resuming holds', async () => {
  const { wait } = await ride(180);
  await wait(10); engine.pause(); const p = engine.positionS()!;
  for (let i = 0; i < 20; i++) { engine.resume(); engine.resume(); await vi.advanceTimersByTimeAsync(0); engine.pause(); }
  expect(engine.positionS()).toBeCloseTo(p);
  await wait(3); expect(engine.getState()).toBe('paused');
  engine.resume(); engine.stop(); await wait(3);
  expect(engine.getState()).toBe('idle');
});
