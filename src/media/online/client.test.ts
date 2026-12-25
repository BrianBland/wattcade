import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SongMeta } from '../library/store';
import { searchOnline } from './client';
import { MediaTimings } from './timing';
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const config = { url: 'https://media.test', token: '', enabled: true, bufferS: 180 as const };
const busy = () => new Response(JSON.stringify({ error: 'busy' }), { status: 429 });

it('retries a search while cancelled parallel extractions release server slots', async () => {
  vi.useFakeTimers(); vi.stubGlobal('location', { origin: 'https://app.test' });
  const fetch = vi.fn().mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy())
    .mockResolvedValue(new Response(JSON.stringify({ tracks: [] })));
  vi.stubGlobal('fetch', fetch);
  const search = searchOnline('youtube', 'next', config);
  await vi.advanceTimersByTimeAsync(750);
  expect(await search).toEqual([]); expect(fetch).toHaveBeenCalledTimes(3);
});
it('cancels a search during busy backoff without sending another request', async () => {
  vi.useFakeTimers(); vi.stubGlobal('location', { origin: 'https://app.test' });
  const fetch = vi.fn().mockImplementation(async () => busy()); vi.stubGlobal('fetch', fetch);
  const abort = new AbortController();
  const search = searchOnline('youtube', 'next', config, abort.signal);
  const rejected = expect(search).rejects.toThrow('cancelled');
  await vi.advanceTimersByTimeAsync(1); abort.abort(); await rejected;
  await vi.runAllTimersAsync(); expect(fetch).toHaveBeenCalledTimes(1);
});

describe('one window of online music', () => {
  const song = { id: 'youtube:a', source: 'youtube', title: 'A', artist: 'B', durationS: 200, addedAt: 0, status: 'remote', sourceUrl: 'https://www.youtube.com/watch?v=a' } as SongMeta;
  /** A fresh page: `answer` is the server's content type for each request, `plays` the types this browser can decode. */
  async function page(answer: (format: unknown) => string, plays: string[]) {
    vi.resetModules(); vi.stubGlobal('location', { origin: 'https://app.test' });
    const asked: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: URL, init: RequestInit) => {
      const body = JSON.parse(init.body as string), type = answer(body.format);
      asked.push(body); return new Response(type, { headers: { 'Content-Type': type } });
    });
    const { loadAudioWindow } = await import('./client');
    const decode = async (data: ArrayBuffer) => {
      const type = new TextDecoder().decode(data);
      if (!plays.includes(type)) throw new Error(`cannot decode ${type}`);
      return { type } as unknown as AudioBuffer;
    };
    return { asked, load: (startS: number, timings?: MediaTimings) => loadAudioWindow(song, startS, 34, decode, config, undefined, timings) };
  }
  const newServer = (format: unknown) => (format === 'flac' ? 'audio/flac' : 'audio/wav'), oldServer = () => 'audio/wav';
  const both = ['audio/wav', 'audio/flac'];

  it('asks for FLAC and plays it', async () => {
    const { asked, load } = await page(newServer, both);
    expect(await load(28)).toEqual({ type: 'audio/flac' });
    expect(asked).toEqual([{ url: song.sourceUrl, startS: 28, durationS: 34, format: 'flac' }]);
  });
  it('plays the WAV that a media server from before FLAC sends', async () => {
    const { asked, load } = await page(oldServer, both);
    expect(await load(0)).toEqual({ type: 'audio/wav' }); expect(asked).toHaveLength(1);
  });
  it('fetches a FLAC window it cannot decode again as WAV, once, and stays on WAV', async () => {
    const { asked, load } = await page(newServer, ['audio/wav']), timings = new MediaTimings();
    expect(await Promise.all([load(0, timings), load(28, timings)])).toEqual([{ type: 'audio/wav' }, { type: 'audio/wav' }]);
    expect(asked.map((a) => [a.startS, a.format])).toEqual([[0, 'flac'], [28, 'flac'], [0, undefined], [28, undefined]]);
    expect(timings.snapshot().map((r) => [r.stage, r.count, r.failed])).toEqual([['fetch', 4, 0], ['decode', 4, 2]]);
    await load(58); expect(asked.slice(4).map((a) => [a.startS, a.format])).toEqual([[58, undefined]]);
  });
  it('gives up on a window that does not decode as WAV either, and does not blame FLAC for bad WAV', async () => {
    const broken = await page(newServer, []);
    await expect(broken.load(0)).rejects.toThrow('cannot decode audio/wav'); expect(broken.asked).toHaveLength(2);
    const old = await page(oldServer, []);
    await expect(old.load(0)).rejects.toThrow('cannot decode audio/wav'); await expect(old.load(28)).rejects.toThrow();
    expect(old.asked.map((a) => a.format)).toEqual(['flac', 'flac']);
  });
  it('refuses anything that is not WAV or FLAC', async () => {
    const { asked, load } = await page(() => 'text/html', both);
    await expect(load(0)).rejects.toThrow('did not return'); expect(asked).toHaveLength(1);
  });
});
