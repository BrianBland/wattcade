// The picker's queue against a media server that does not answer: off, starting again, or the line dropped.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SongMeta } from '../library/store';
import { loadAudioRange } from './client';
import { PreviewPrefetch } from './prefetch';
import { estimatedAnalysis } from './rolling';

const config = { url: 'https://media.test', token: '', enabled: true, bufferS: 180 as const };
const song = (id: string, durationS = 60): SongMeta => ({ id, source: 'youtube', title: id, artist: 'A', durationS, addedAt: 0, status: 'remote', sourceUrl: `https://www.youtube.com/watch?v=${id}` });
const off = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };
const wav = async () => new Response(new ArrayBuffer(8), { headers: { 'Content-Type': 'audio/wav' } });
const says = (status: number, error?: string) => async () => new Response(error ? JSON.stringify({ error }) : '<html>', { status });
/** What the server does; `asked`: the song of every request. */
let server: () => Promise<Response>, asked: string[], analyse: () => void, pf: PreviewPrefetch, shown: string[];
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('location', { origin: 'https://app.test' });
  server = off; asked = []; shown = []; analyse = () => {};
  vi.stubGlobal('fetch', (_: URL, init: RequestInit) => {
    asked.push(JSON.parse(init.body as string).url.slice(-1));
    return new Promise<Response>((ok, no) => { init.signal!.addEventListener('abort', () => no(init.signal!.reason)); server().then(ok, no); });
  });
  pf = new PreviewPrefetch({ concurrency: 2, firstTrackWindows: 2, onChange: () => { const p = pf.get('a'); if (p) shown.push(p.state); },
    load: async (m, start, dur, signal) => { await loadAudioRange(m, start, dur, config, signal); return async () => { analyse(); return { analysis: estimatedAnalysis(dur), beats: [] }; }; } });
});
afterEach(() => { pf.cancel(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const after = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);
const states = (...ids: string[]) => ids.map((id) => pf.get(id)?.state);

it('gets every song by itself once a server that was off is back', async () => {
  pf.setQueue([song('a'), song('b'), song('c')]); await after(1);
  expect(states('a', 'b', 'c')).toEqual(['error', 'error', 'error']);
  server = wav; await after(4);
  expect(states('a', 'b', 'c')).toEqual(['complete', 'partial', 'partial']);
  expect(pf.get('b')!.error).toBeUndefined();
});
it('takes up a song where the server went away in the middle of it', async () => {
  let n = 0; server = () => (++n === 2 ? says(502)() : wav());
  pf.setQueue([song('a')]); await after(1);
  expect(pf.get('a')).toMatchObject({ state: 'error', error: 'Audio resolver failed (502)', coveredS: 30 });
  await after(4);
  expect(pf.get('a')).toMatchObject({ state: 'complete', coveredS: 60 }); expect(asked).toHaveLength(3);
});
it('shows the same error the whole time a server is off, and asks for one song at a time, ever more rarely', async () => {
  pf.setQueue([...'abcdefghij'].map((id) => song(id))); await after(1);
  expect(asked).toHaveLength(11); shown = [];
  await after(59); expect(asked.slice(11)).toEqual(['a', 'a', 'a', 'a']); // after 4, 12, 28 and 58 s
  await after(600); expect(asked).toHaveLength(35);
  expect(new Set(shown)).toEqual(new Set(['error']));
  for (const id of 'abcdefghij') expect(pf.get(id)).toMatchObject({ state: 'error', error: 'Failed to fetch' });
});
it.each([
  ['a wrong token', 401, 'Resolver token is invalid.'],
  ['an address with no media server', 404, undefined],
  ['a song the source refuses', 400, 'The source could not be extracted.'],
])('%s is final: the message stays and nothing is asked again', async (_, status, error) => {
  server = says(status, error); pf.setQueue([song('a'), song('b')]); await after(1);
  const n = asked.length; await after(600);
  expect(asked).toHaveLength(n);
  for (const id of 'ab') expect(pf.get(id)).toMatchObject({ state: 'error', error: error ?? `Audio resolver failed (${status})` });
});
it('a song refused after all gets its own message, and the others their turn', async () => {
  pf.setQueue([song('a'), song('b')]); await after(1);
  let n = 0; server = () => (++n === 1 ? says(400, 'The source could not be extracted.')() : wav()); await after(4);
  expect(pf.get('a')).toMatchObject({ state: 'error', error: 'The source could not be extracted.' });
  expect(states('b')).toEqual(['partial']);
  await after(600); expect(asked).toEqual(['a', 'a', 'b', 'a', 'b']);
});
it('does not download a song again because its analysis failed', async () => {
  server = wav; analyse = () => { throw new TypeError('x is not a function'); };
  pf.setQueue([song('b', 30)]); await after(600);
  expect(states('b')).toEqual(['error']); expect(asked).toEqual(['b']);
});
it('stops asking when the song is taken out of the list or the picker closes', async () => {
  pf.setQueue([song('a'), song('b')]); await after(1); pf.setQueue([song('b')]); asked = [];
  await after(4); expect(asked).toEqual(['b']);
  pf.setQueue([]); await after(600); expect(asked).toEqual(['b']);
  pf.setQueue([song('a')]); await after(1); pf.cancel(); asked = [];
  await after(600); expect(asked).toEqual([]);
});
it('Start waits neither for the next try nor for one that hangs, and keeps what is ready', async () => {
  let n = 0; server = () => (++n === 1 ? wav() : off());
  pf.setQueue([song('a')]); await after(1);
  server = () => new Promise(() => {}); await after(4); expect(asked).toHaveLength(3); // the third one hangs
  let seeds: Map<string, unknown[]> | undefined; void pf.takeSeeds().then((s) => { seeds = s; });
  await after(0); expect(seeds!.get('a')).toHaveLength(1);
  await after(600); expect(asked).toHaveLength(3);
});
it('a search in between does not end the asking, and a song just added does not wait for a try that hangs', async () => {
  pf.setQueue([song('a')]); await after(1); server = () => new Promise(() => {});
  await after(4); expect(asked).toEqual(['a', 'a', 'a']);
  pf.pause(true); await after(60); expect(asked).toHaveLength(3); pf.pause(false); expect(asked).toHaveLength(4);
  server = wav; pf.setQueue([song('a'), song('b')]); await after(1);
  expect(asked[4]).toBe('b'); expect(states('a', 'b')).toEqual(['complete', 'partial']);
});
