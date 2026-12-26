// Restart plays the same songs from the start: the first one is already decoded, so the new ride's music need not wait for it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { planMix } from '../mix/plan';
import { estimatedAnalysis } from '../online/rolling';
import type { RangeSource } from '../online/rolling';
import { MixEngine } from '../player/engine';

let engine: MixEngine, ctx: ReturnType<typeof fakeAudioContext>, decoded: string[];
const mix = (...ids: string[]) => planMix(ids.map((id) => ({ id, title: '', artist: '', analysis: estimatedAnalysis(60) })), 'crossfade');
const playing = () => ctx.createBufferSource.mock.results.map((r) => (r.value as { buffer: { song: string } | null }).buffer).filter((b) => b?.song);
/** What GameHost does once its game is up. */
const ride = async (plan: ReturnType<typeof mix>) => { engine.load(plan); engine.preload(); await engine.start(); expect(engine.getState()).toBe('playing'); };
const held = () => (engine as unknown as { kept: { id: string } | null }).kept?.id ?? null;
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('fetch', async (url: string) => ({ arrayBuffer: async () => url }));
  ctx = fakeAudioContext(); decoded = [];
  const source = ctx.createBufferSource; ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
  ctx.decodeAudioData = vi.fn(async (song: string) => { decoded.push(song); return { song, duration: 60, length: 60 * 44100, numberOfChannels: 2 }; }) as never;
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async (id) => id });
});
afterEach(() => { engine.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('a Restart plays the song it already has, however often, and holds one copy of it', async () => {
  const plan = mix('a', 'b'); await ride(plan);
  for (let i = 0; i < 3; i++) { engine.stop(true); expect(held()).toBe('a'); await ride(plan); expect(held()).toBeNull(); }
  expect(decoded).toEqual(['a']);
  expect(playing()).toHaveLength(4); expect(new Set(playing()).size).toBe(1);
});
it('also when the old ride is only taken down after the new one has loaded its music', async () => {
  const plan = mix('a'); await ride(plan);
  engine.load(plan); engine.preload(); engine.stop(true); await engine.start();
  expect(decoded).toEqual(['a']); expect(engine.getState()).toBe('playing');
});
it('is let go at once on every other way out, and after 5 s if the ride never comes', async () => {
  const plan = mix('a'); await ride(plan);
  engine.stop(); expect(held()).toBeNull(); await ride(plan); expect(decoded).toEqual(['a', 'a']);
  engine.stop(true); engine.stop(); expect(held()).toBeNull();
  await ride(plan); engine.stop(true); vi.advanceTimersByTime(4900); expect(held()).toBe('a');
  vi.advanceTimersByTime(200); expect(held()).toBeNull();
  await ride(plan); expect(decoded).toHaveLength(4);
});
it('is let go when another mix is loaded instead', async () => {
  await ride(mix('a')); engine.stop(true); engine.load(mix('b')); expect(held()).toBeNull();
  await ride(mix('a')); engine.stop(true);
  engine.load(mix('a'), { cancel: vi.fn(), dispose: vi.fn(), prepare: async () => {}, readyThrough: () => 0, debug: () => ({}) } as unknown as RangeSource);
  expect(held()).toBeNull();
});
it('late in the mix the first song is long gone: it is decoded again, and nothing else is kept', async () => {
  const plan = mix('a', 'b'); await ride(plan);
  while (ctx.currentTime < plan.entries[0]!.endP + 3) { ctx.currentTime += 0.5; await vi.advanceTimersByTimeAsync(100); }
  engine.stop(true); expect(held()).toBeNull(); await ride(plan);
  expect(decoded).toEqual(['a', 'b', 'a']);
});
it('a Restart before the song was decoded decodes it once more, and plays', async () => {
  const plan = mix('a'); engine.load(plan); engine.preload(); engine.stop(true); expect(held()).toBeNull();
  await ride(plan); await vi.advanceTimersByTimeAsync(0);
  expect(playing()).toHaveLength(1);
});
