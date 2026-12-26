// @vitest-environment jsdom
// The songs a rider has queued are analysed before the rest of an import: Start waits for them, not for the whole album.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../../contracts';
import { MediaLibrary } from '../../media/library/library';
import { MemoryStorage } from '../../media/library/store';
import { queueStorageKey, serializeQueue } from '../../media/queue';
import { makeScore } from '../../media/synth/score';
import { scoreAnalysis } from '../../media/synth/truth';
import { defaultProfile } from '../../progression';

let lib: MediaLibrary;
vi.mock('../services', async (load) => ({ ...(await load<object>()), mediaLibrary: () => lib, hasConnectedController: () => false, subscribeDevices: () => () => {}, unlockMedia: () => {}, prepareStreamWindow: vi.fn(), rollingMediaRun: vi.fn() }));
vi.mock('../menuInput', () => ({ onMenuPress: () => () => {} }));
const { MediaPicker } = await import('./MediaPicker');

const RESULT = scoreAnalysis(makeScore('edm', 9, { short: true }));
/** A library whose analyser takes one song at a time and finishes it when told to. `order` = the songs it was given. */
function bench(storage = new MemoryStorage()) {
  const order: string[] = []; let finish: ((fail?: boolean) => void) | null = null;
  const lib = new MediaLibrary({
    storage, now: () => 1,
    analyze: async (blob) => {
      const byte = new Uint8Array(await blob.arrayBuffer())[0];
      order.push(`song${byte}`);
      return new Promise((ok, no) => { finish = (fail) => { finish = null; if (fail) no(new Error('bad file')); else ok(RESULT); }; });
    },
  });
  const started = (n: number) => vi.waitFor(() => { if (order.length < n) throw new Error(`${order.length} of ${n} started`); });
  return {
    lib, order, storage, started,
    /** Finish the song being analysed, and wait for the next to start (unless it was the last). */
    next: async (o: { fail?: boolean; last?: boolean } = {}) => { const n = order.length; await vi.waitFor(() => { if (!finish) throw new Error('nothing to finish'); }); finish!(o.fail); if (o.last) await lib.idle(); else await started(n + 1); },
  };
}
const files = (n: number, from = 1) => Array.from({ length: n }, (_, i) => new File([Uint8Array.from([from + i])], `song${from + i}.mp3`, { type: 'audio/mpeg' }));
const album = async (b: ReturnType<typeof bench>, n: number) => { const ids = (await b.lib.importFiles(files(n))).map((m) => m.id); await b.started(1); return ids; };

describe('which song is analysed next', () => {
  it('goes in the order added while nothing is queued', async () => {
    const b = bench(); await album(b, 4);
    for (let i = 0; i < 3; i++) await b.next();
    await b.next({ last: true });
    expect(b.order).toEqual(['song1', 'song2', 'song3', 'song4']);
  });

  it('lets the running song finish, then takes the queued ones in riding order, then the rest', async () => {
    const b = bench(), ids = await album(b, 6);
    b.lib.prefer(['demo:x', ids[5], ids[3], ids[5]]); // a generated song and a song queued twice change nothing
    for (let i = 0; i < 5; i++) await b.next();
    await b.next({ last: true });
    expect(b.order).toEqual(['song1', 'song6', 'song4', 'song2', 'song3', 'song5']);
    for (const id of ids) { expect((await b.lib.get(id))?.status).toBe('ready'); expect(await b.lib.analysis(id)).toEqual(RESULT); }
  });

  it('puts a song taken off the queue back in its old place, and skips one deleted while it waits', async () => {
    const b = bench(), ids = await album(b, 6);
    b.lib.prefer([ids[5], ids[4], ids[3]]);
    b.lib.prefer([ids[4], ids[3]]);
    await b.lib.remove(ids[4]);
    for (let i = 0; i < 4; i++) await b.next();
    expect(b.order).toEqual(['song1', 'song4', 'song2', 'song3', 'song6']);
    await b.next({ last: true });
    expect(await b.lib.get(ids[4])).toBeUndefined();
  });

  it('goes on after a broken song, and takes a retried one next', async () => {
    const b = bench(), ids = await album(b, 6);
    b.lib.prefer([ids[2], ids[4]]);
    await b.next();
    await b.next({ fail: true }); // song3 is broken: the queued song5 is next
    expect((await b.lib.get(ids[2]))?.status).toBe('error');
    b.lib.prefer([ids[4], ids[3]]);
    b.lib.retry(ids[2]); // not queued any more, but asked for: after the queued ones, before the rest
    for (let i = 0; i < 4; i++) await b.next();
    await b.next({ last: true });
    expect(b.order).toEqual(['song1', 'song3', 'song5', 'song4', 'song3', 'song2', 'song6']);
    expect((await b.lib.get(ids[2]))?.status).toBe('ready');
  });

  it('starts with the queued songs after the app was closed halfway', async () => {
    const storage = new MemoryStorage(), before = bench(storage), ids = await album(before, 4);
    const b = bench(storage);
    b.lib.prefer([ids[3], ids[2]]);
    await b.lib.resume(); await b.started(1);
    for (let i = 0; i < 3; i++) await b.next();
    await b.next({ last: true });
    expect(b.order).toEqual(['song4', 'song3', 'song1', 'song2']);
  });
});

describe('the music picker', () => {
  const game = { id: 'cadenza', title: 'Cadenza' } as GameModule;
  let host: HTMLDivElement;
  beforeEach(() => {
    localStorage.clear(); host = document.createElement('div'); document.body.append(host);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => { close(); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const open = (p: Profile) => act(() => render(<MediaPicker key={p.id} game={game} profile={p} onStart={() => {}} onBack={() => {}} />, host));
  const close = () => act(() => render(null, host));
  const button = (label: string) => vi.waitFor(() => { const e = host.querySelector<HTMLElement>(`[aria-label="${label}"]`); if (!e) throw new Error(`no "${label}"`); return e; });
  const tap = async (label: string) => { const e = await button(label); act(() => e.click()); };

  it('has the queued song analysed next, also while the picker is closed, until it is taken off the queue', async () => {
    const b = bench(), p = defaultProfile('T'); lib = b.lib;
    await album(b, 6); open(p);
    await tap('Add song5 to the queue'); await tap('Add song4 to the queue');
    close();
    await b.next(); expect(b.order).toEqual(['song1', 'song5']);
    open(p); await tap('Remove song4 from the queue'); await tap('Add song6 to the queue');
    await b.next(); await b.next();
    expect(b.order).toEqual(['song1', 'song5', 'song6', 'song2']);
  });

  it('has the queue of the last visit analysed first, and the next rider’s once they open the picker', async () => {
    const storage = new MemoryStorage(), ids = await album(bench(storage), 6), [one, two] = [defaultProfile('One'), defaultProfile('Two')];
    const queue = (p: Profile, ...songs: string[]) => localStorage.setItem(queueStorageKey(p.id), serializeQueue(songs.map((songId) => ({ songId, origin: { kind: 'manual' } })), 'automix'));
    queue(one, ids[4], ids[5]); queue(two, ids[2]);
    const b = bench(storage); lib = b.lib; void lib.resume(); // as the app does when the picker first asks for the library
    open(one); await b.started(1); expect(b.order).toEqual(['song5']);
    open(two); await b.next();
    expect(b.order).toEqual(['song5', 'song3']);
  });

  it('lists the first songs, ready to queue and start, while the rest of the import is still being added', async () => {
    const b = bench(); lib = b.lib; open(defaultProfile('T'));
    await vi.waitFor(() => expect(host.querySelector('.mp-row')).not.toBeNull()); // the samples: there are no songs yet
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!, picked = files(3);
    let read!: () => void; const slow = picked[2].arrayBuffer.bind(picked[2]);
    picked[2].arrayBuffer = () => new Promise((ok) => { read = () => ok(slow()); });
    Object.defineProperty(input, 'files', { value: picked });
    act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(host.textContent).not.toContain('No songs yet');
    await tap('Add song1 to the queue');
    await b.next();
    await vi.waitFor(() => expect(host.querySelector('.mp-queue')?.textContent).toContain('Start ride'));
    expect(host.textContent).not.toContain('song3');
    read(); await button('Add song3 to the queue');
  });
});
