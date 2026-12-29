// @vitest-environment jsdom
// An online mix through the real picker, services, queue and player. Only the network, the sound card and the analysis are pretend.
import 'fake-indexeddb/auto';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../../contracts';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { estimatedAnalysis, PreviewPrefetch, type SongMeta } from '../../media';
import { queueStorageKey, serializeQueue } from '../../media/queue';
import type { MediaRun } from '../types';

const analysed = vi.hoisted(() => [] as number[]);
vi.mock('../../media/analysis/client', () => ({ analyzeInWorker: vi.fn(), renderSynthWav: vi.fn(), analyzeWindowInWorker: async (pcm: Float32Array, sr: number) => {
  const s = pcm.length / sr, beats = Array.from({ length: Math.floor(s * 2) }, (_, i) => i / 2); analysed.push(s);
  return { analysis: { ...estimatedAnalysis(s), bpm: 120, beats }, beats: beats.map((t) => ({ t, low: 1, energy: 1, loud: 10, act: 1, timbre: new Float32Array(12), chroma: new Float32Array(12) })) };
} }));

let services: typeof import('../services'), Picker: typeof import('./MediaPicker').MediaPicker;
beforeAll(async () => { services = await import('../services'); Picker = (await import('./MediaPicker')).MediaPicker; }, 120_000);

const profile = { id: 'rider', settings: {} } as Profile, game = { id: 'cadenza', title: 'Cadenza' } as GameModule;
const song = (id: string, durationS = 1800): SongMeta => ({ id: `youtube:${id}`, source: 'youtube', title: id, artist: '', durationS, addedAt: 0, status: 'remote', sourceUrl: `https://www.youtube.com/watch?v=${id}` });
/** `song@second` of every piece the media server was asked for; `cut`: no network. */
let asked: string[] = [], cut = false;
beforeEach(() => {
  asked = []; cut = false; analysed.length = 0; localStorage.clear();
  localStorage.setItem('wattcade.media.server', JSON.stringify({ enabled: true, url: '/media-resolver', token: '', bufferS: 180 }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  HTMLCanvasElement.prototype.getContext = () => null;
  vi.stubGlobal('AudioContext', function () {
    const ctx = fakeAudioContext(), source = ctx.createBufferSource;
    ctx.createBufferSource = vi.fn(() => ({ ...source(), playbackRate: ctx.createGain().gain }));
    // Like the real one, decoding empties the bytes it is given.
    return Object.assign(ctx, { decodeAudioData: async (data: ArrayBuffer) => { const [startS, duration] = new Float32Array(structuredClone(data, { transfer: [data] })); return { startS, duration, length: duration * 10, sampleRate: 10, numberOfChannels: 1, getChannelData: () => new Float32Array(duration * 10) }; } });
  });
  vi.stubGlobal('fetch', async (_url: URL, init: RequestInit) => {
    const { url, startS, durationS } = JSON.parse(init.body as string); asked.push(`${url.slice(-1)}@${startS}`);
    if (cut) throw new TypeError('Failed to fetch');
    return new Response(new Float32Array([startS, durationS]).buffer, { headers: { 'Content-Type': 'audio/wav' } });
  });
});
afterEach(() => { services.mediaEngine().stop(); vi.unstubAllGlobals(); });

/** Opens the picker with these songs queued, waits for `ready` pieces of the first one, and presses Start. */
async function pick(songs: SongMeta[], ready = 6): Promise<MediaRun> {
  for (const s of songs) await services.mediaLibrary().rememberOnline(s);
  localStorage.setItem(queueStorageKey(profile.id), serializeQueue(songs.map((s) => ({ songId: s.id, origin: { kind: 'manual' } })), 'crossfade'));
  const host = document.createElement('div'); let run: MediaRun | null = null, picker!: PreviewPrefetch;
  const setQueue = vi.spyOn(PreviewPrefetch.prototype, 'setQueue').mockImplementation(function (this: PreviewPrefetch, q) { picker = this; setQueue.mockRestore(); this.setQueue(q); });
  await act(async () => render(<Picker game={game} profile={profile} onStart={(r) => { run = r; }} onBack={() => {}} />, host));
  await vi.waitFor(() => expect(picker.get(songs[0].id)?.windows.length).toBe(ready));
  await act(async () => { [...host.querySelectorAll('button')].find((b) => /Start ride/.test(b.textContent!))!.click(); });
  await vi.waitFor(() => expect(run).not.toBeNull());
  await act(async () => render(null, host));
  return run!;
}
/** What GameHost does with the mix when its game is up; resolves once the music plays. Returns what is loaded, in order. */
async function play(run: MediaRun) {
  const engine = services.mediaEngine(); engine.load(run.plan, run.rolling); engine.preload(); await engine.start();
  expect(engine.getState()).toBe('playing');
  await vi.waitFor(() => expect(run.rolling!.windows(run.plan.entries[0])).toHaveLength(6));
  return run.rolling!.windows(run.plan.entries[0]).map((w) => [w.startS, w.endS, w.bufferStartS, (w.buffer as unknown as { startS: number }).startS]);
}

it('a restart plays the opening it already has: nothing is downloaded or analysed again, and the music is the same', async () => {
  const run = await pick([song('a')]), first = await play(run), timeline = JSON.stringify(run.timeline), known = analysed.length;
  expect(asked).toEqual(['a@0', 'a@28', 'a@58', 'a@88', 'a@118', 'a@148']);
  for (let i = 0; i < 3; i++) {
    services.mediaEngine().stop();
    expect(await play(run)).toEqual(first);
  }
  expect(asked).toHaveLength(6);
  expect(analysed).toHaveLength(known);
  expect(JSON.stringify(run.timeline)).toBe(timeline);
});
it('the same mix picked again downloads nothing, and starts with no network at all', async () => {
  const run = await pick([song('b')]), first = await play(run); services.mediaEngine().stop();
  asked = []; cut = true;
  const again = await pick([song('b')]);
  expect(await play(again)).toEqual(first);
  expect(again.timeline).toEqual(run.timeline);
  expect(asked).toEqual([]);
});
it('only the last mix is kept, and only until another game starts', async () => {
  await play(await pick([song('c')])); await play(await pick([song('d')])); asked = [];
  await play(await pick([song('c')]));
  expect(asked).toHaveLength(6);
  const other = { id: 'other', createSim: () => { throw new Error('far enough'); } } as unknown as GameModule;
  expect(() => services.startSession(other, { id: 'rider', settings: {} } as Profile, () => {})).toThrow(); asked = [];
  await play(await pick([song('c')]));
  expect(asked).toHaveLength(6);
});
it("lets go of the picker's decoded audio once the ride has taken it over", async () => {
  const take = vi.spyOn(PreviewPrefetch.prototype, 'takeSeeds');
  const run = await pick([song('e')]), seeds = await take.mock.results[0].value; take.mockRestore();
  expect(run.rolling!.windows(run.plan.entries[0])).toHaveLength(6);
  expect(seeds.size).toBe(0);
});
