// A decoded song is 88 MB at 4 minutes, so a deck must let go of it when it ends, and only of that one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { planMix } from '../mix/plan';
import { estimatedAnalysis } from '../online/rolling';
import { MixEngine } from '../player/engine';

type Source = { buffer: { song: string } | null; onended: () => void; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
let engine: MixEngine;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', async (url: string) => ({ arrayBuffer: async () => url })); });
afterEach(() => { engine.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Three 60 s songs, crossfaded; `at(p)` moves the clock there in ticks and ends the sources that should have ended. */
async function ride() {
  const ctx = fakeAudioContext();
  const source = ctx.createBufferSource;
  ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
  ctx.decodeAudioData = vi.fn(async (url: unknown) => ({ song: url, duration: 60, length: 60 * 44100, numberOfChannels: 2 })) as never;
  const plan = planMix(['a', 'b', 'c'].map((id) => ({ id, title: '', artist: '', analysis: estimatedAnalysis(60) })), 'crossfade');
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async (id) => id });
  engine.load(plan); await engine.start();
  const sources = () => ctx.createBufferSource.mock.results.map((r) => r.value as Source).filter((s) => s.buffer?.song);
  const ended = new Set<Source>();
  const at = async (ctxTime: number) => {
    while (ctx.currentTime < ctxTime) {
      ctx.currentTime = Math.min(ctxTime, ctx.currentTime + 0.5); await vi.advanceTimersByTimeAsync(100);
      for (const s of sources()) if (!ended.has(s) && s.stop.mock.calls.some(([t]) => (t ?? 0) <= ctx.currentTime)) { ended.add(s); s.onended(); }
    }
  };
  const held = () => (engine as unknown as { decks: { src: Source | null }[] }).decks.flatMap((d) => (d.src ? [d.src.buffer!.song] : []));
  return { ctx, plan, at, held, sources };
}

it('holds both songs through a crossfade, then only the one still playing', async () => {
  const { plan, at, held } = await ride(), [a, b] = plan.entries as [typeof plan.entries[0], typeof plan.entries[0]];
  expect(held()).toEqual(['a']);
  expect(b.startP).toBeLessThan(a.endP); // they do overlap
  await at((b.startP + a.endP) / 2); expect(held()).toEqual(['a', 'b']);
  await at(a.endP + 1); expect(held()).toEqual(['b']);
  await at(b.endP + 1); expect(held()).toEqual(['c']);
  await at(plan.durationS + 1); expect(held()).toEqual([]);
  expect(engine.getState()).toBe('ended');
});

it('keeps the new song when the old one on that deck reports its end late', async () => {
  const { at, held, sources } = await ride();
  await at(5); const old = sources()[0]!;
  engine.seek(20); await vi.advanceTimersByTimeAsync(0);
  expect(held()).toEqual(['a']); expect(sources()).toHaveLength(2);
  old.onended();
  expect(held()).toEqual(['a']);
  engine.seek(0); expect(sources()[1]!.stop).toHaveBeenLastCalledWith(); // still the deck's to stop
});

it('lets go on pause and stop, and picks the song up again on resume', async () => {
  const { at, held, sources } = await ride();
  await at(10); engine.pause();
  expect(held()).toEqual([]); sources()[0]!.onended();
  engine.resume(); await vi.advanceTimersByTimeAsync(0);
  expect(held()).toEqual(['a']);
  expect(sources()[1]!.start.mock.calls[0]![1]).toBeCloseTo(9.9, 1); // from where it was
  engine.stop(); expect(held()).toEqual([]);
  expect(engine.debug().state).toBe('idle');
});
