import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import type { SongMeta } from '../library/store';
import { loadAudioRange } from '../online/client';
import { RollingQueue, estimatedAnalysis, type RangeSource } from '../online/rolling';
import { MixEngine } from '../player/engine';

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('location', { origin: 'https://app.test' }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const config = { url: 'https://media.test', token: '', enabled: true, bufferS: 180 as const };
const song = { sourceUrl: 'https://songs.test/1' } as SongMeta;
const SIZE = 6_000_000;

/** A server that answers after `answerS` and then sends the piece, `part` bytes every 5 s, standing still after `stopAt` bytes. */
function server(answerS: number, part = SIZE, stopAt = Infinity) {
  const fetch = vi.fn((_url: unknown, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    const { signal } = init, cut = () => new DOMException('Aborted', 'AbortError');
    signal?.addEventListener('abort', () => reject(cut()));
    setTimeout(() => {
      let sent = 0, timer: ReturnType<typeof setInterval>;
      const body = new ReadableStream<Uint8Array>({ start(c) {
        signal?.addEventListener('abort', () => { clearInterval(timer); c.error(cut()); });
        timer = setInterval(() => {
          if (sent >= stopAt) return;
          const n = Math.min(part, SIZE - sent); sent += n; c.enqueue(new Uint8Array(n));
          if (sent === SIZE) { clearInterval(timer); c.close(); }
        }, 5000);
      } });
      resolve(new Response(body, { headers: { 'Content-Type': 'audio/wav' } }));
    }, answerS * 1000);
  }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
/** Seconds until the piece is there, or until it is given up (negative). */
async function outcome(piece: Promise<ArrayBuffer>, maxS = 900): Promise<{ s: number; size?: number; error?: string }> {
  const t0 = Date.now(); let end: { s: number; size?: number; error?: string } | undefined;
  const s = () => Math.round((Date.now() - t0) / 1000);
  piece.then((b) => { end = { s: s(), size: b.byteLength }; }, (e) => { end = { s: s(), error: String(e.message) }; });
  for (let i = 0; i < maxS && !end; i++) await vi.advanceTimersByTimeAsync(1000);
  return end ?? { s: Infinity };
}

it('gives up on a piece nobody answers, once the server itself would have given up', async () => {
  server(1e6);
  expect(await outcome(loadAudioRange(song, 0, 34, config))).toEqual({ s: 95, error: 'The media server stopped answering.' });
});
it('gives up on a piece that stands still halfway', async () => {
  server(3, 1_000_000, 2_000_000);
  const { s, error } = await outcome(loadAudioRange(song, 0, 34, config));
  expect(error).toBe('The media server stopped answering.'); expect(s).toBe(3 + 10 + 30);
});
it('never cuts off a slow server or a slow line', async () => {
  server(90);   // the longest the server works on one piece
  expect((await outcome(loadAudioRange(song, 0, 34, config))).size).toBe(SIZE);
  server(90, 100_000);   // and then a line of 0.16 Mbit/s
  expect((await outcome(loadAudioRange(song, 0, 34, config))).size).toBe(SIZE);
});
it('stops at once when the ride no longer wants the piece, and leaves no timer behind', async () => {
  const fetch = server(1e6), abort = new AbortController();
  const piece = outcome(loadAudioRange(song, 0, 34, config, abort.signal), 5);
  abort.abort();
  expect((await piece).error).toBe('Aborted');
  expect(fetch.mock.calls[0][1].signal!.aborted).toBe(true);
});

it('asks again with growing pauses while the server is out of reach, and right away after a success', async () => {
  const ctx = fakeAudioContext(), t0 = Date.now(), at: number[] = [];
  let down = true;
  const queue = new RollingQueue([{ id: 'stream', title: '', artist: '', analysis: estimatedAnalysis(600) }], 'continuous', 180, async () => { throw new Error('unused'); });
  const ranges: RangeSource = { prepare: async () => { at.push((Date.now() - t0) / 1000); if (down) throw new Error('Failed to fetch'); },
    windows: () => [], readyThrough: () => 180, evict() {}, cancel() {}, dispose() {}, debug: () => ({}) };
  const engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => '' });
  engine.load(queue.plan, ranges);
  await engine.start(); at.length = 0;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(at.length).toBeGreaterThan(12); expect(at.length).toBeLessThan(20);
  expect(at[1] - at[0]).toBeCloseTo(1, 0); expect(at[2] - at[1]).toBeCloseTo(2, 0); expect(at[9] - at[8]).toBeCloseTo(4, 0);
  expect(engine.debug().error).toContain('Failed to fetch');
  down = false; at.length = 0;
  await vi.advanceTimersByTimeAsync(5000);
  expect(at[0]).toBeDefined(); expect(at.length).toBeGreaterThan(8);   // as before: the queue decides what is left to do
  expect(engine.debug().error).toBeUndefined();
  engine.dispose();
});
