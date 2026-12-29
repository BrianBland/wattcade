// @vitest-environment jsdom
// An import of hundreds of songs: the list keeps up without being read and drawn again at every step of every song.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule } from '../../contracts';
import { MediaLibrary } from '../../media/library/library';
import { MemoryStorage } from '../../media/library/store';
import { makeScore } from '../../media/synth/score';
import { scoreAnalysis } from '../../media/synth/truth';
import { defaultProfile } from '../../progression';
import { REFRESH_MS, spaced } from './pickerModel';

let lib: MediaLibrary;
vi.mock('../services', async (load) => ({ ...(await load<object>()), mediaLibrary: () => lib, hasConnectedController: () => false, subscribeDevices: () => () => {}, unlockMedia: () => {}, prepareStreamWindow: vi.fn(), rollingMediaRun: vi.fn() }));
vi.mock('../menuInput', () => ({ onMenuPress: () => () => {} }));
const { MediaPicker } = await import('./MediaPicker');

describe('spaced', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const later = (ms: number) => { vi.advanceTimersByTime(ms); };

  it('runs the first call at once, and the last of a burst at the end of the pause', () => {
    let state = 0; const seen: number[] = [], s = spaced(() => { seen.push(state); s.done(); }, 250);
    s.call(); expect(seen).toEqual([0]);
    for (state = 1; state < 10; state++) s.call();
    state = 9; later(249); expect(seen).toEqual([0]);
    later(1); expect(seen).toEqual([0, 9]);
    later(5000); expect(seen).toEqual([0, 9]); // nothing new, nothing done
    state = 10; s.call(); expect(seen).toEqual([0, 9, 10]);
  });

  it('rests between two runs however long one takes, and never runs two at once', () => {
    let busy = 0; const began: number[] = [], ended: number[] = [];
    const s = spaced(() => { began.push(Date.now()); expect(++busy).toBe(1); setTimeout(() => { busy--; ended.push(Date.now()); s.done(); }, 400); }, 250);
    for (let ms = 0; ms < 5000; ms += 7) { s.call(); later(7); }
    expect(began.length).toBeGreaterThan(5);
    for (let i = 1; i < began.length; i++) expect(began[i] - ended[i - 1]).toBeGreaterThanOrEqual(250);
  });

  it('counts a call made by the job itself, and one made as the pause ends', () => {
    let runs = 0; const s = spaced(() => { if (++runs === 1) s.call(); s.done(); }, 250);
    s.call(); expect(runs).toBe(1);
    later(250); expect(runs).toBe(2);
    later(250); s.call(); expect(runs).toBe(3);
  });

  it('goes on after a run that never reports back, and does nothing once stopped', () => {
    let runs = 0; const s = spaced(() => { runs++; }, 250);
    s.call(); s.call(); later(1999); expect(runs).toBe(1); later(1); expect(runs).toBe(2);
    s.call(); s.stop(); s.call(); s.done(); later(5000); expect(runs).toBe(2);
  });
});

describe('the song list during an import', () => {
  const RESULT = scoreAnalysis(makeScore('edm', 9, { short: true }));
  const file = (name: string) => new File([name], `${name}.mp3`, { type: 'audio/mpeg' });
  /** `work` decides when a song is done; it gets the song's name. */
  const library = (work: (name: string, progress: (p: number, stage: string) => void) => Promise<void>) => {
    lib = new MediaLibrary({ storage: new MemoryStorage(), now: () => 1, analyze: async (blob, progress) => { await work(await blob.text(), progress); return RESULT; } });
    return { lib, reads: vi.spyOn(lib, 'localSongs') };
  };
  let host: HTMLDivElement;
  beforeEach(() => {
    localStorage.clear(); host = document.createElement('div'); document.body.append(host);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => { close(); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const profile = defaultProfile('T');
  const open = () => act(() => render(<MediaPicker game={{ id: 'cadenza', title: 'Cadenza' } as GameModule} profile={profile} onStart={() => {}} onBack={() => {}} />, host));
  const close = () => act(() => render(null, host));
  const rows = () => [...host.querySelectorAll<HTMLElement>('.mp-row')];
  const row = (name: string) => rows().find((r) => r.querySelector('b')?.textContent === name);
  const chip = (name: string) => row(name)?.querySelector('.mp-chip');
  const settled = (check: () => void) => vi.waitFor(check, { timeout: 3000, interval: 10 });
  /** An empty library opens on the samples: go to the rider's own songs. */
  const openMine = async () => { open(); await settled(() => expect(rows().length).toBeGreaterThan(0)); act(() => host.querySelector<HTMLElement>('.mp-tabs button')!.click()); };

  it('reads the library a few times, not at every step, and ends with every song ready', async () => {
    const { reads } = library(async (_, progress) => { for (let i = 1; i <= 5; i++) { progress(i / 5, 'beats'); await Promise.resolve(); } });
    await openMine(); reads.mockClear();
    const t0 = performance.now(), names = Array.from({ length: 60 }, (_, i) => `song${10 + i}`);
    await lib.importFiles(names.map(file)); await lib.idle();
    await settled(() => { expect(rows()).toHaveLength(60); for (const n of names) expect(chip(n)?.textContent).toMatch(/bpm/); });
    expect(reads.mock.calls.length).toBeLessThanOrEqual(2 + (performance.now() - t0) / REFRESH_MS);
    const done = reads.mock.calls.length; await new Promise((r) => setTimeout(r, 2 * REFRESH_MS)); // and then leaves it alone
    expect(reads.mock.calls.length).toBe(done);
  });

  it('shows a song that finishes during the pause, though nothing happens after it', async () => {
    let finish!: () => void;
    library(() => new Promise((ok) => { finish = ok; }));
    await openMine(); await lib.importFiles([file('song1')]);
    await settled(() => expect(chip('song1')?.querySelector('.ui-spinner')).toBeTruthy()); // just drawn, so the pause has just begun
    finish(); await lib.idle();
    expect(chip('song1')?.textContent).not.toMatch(/bpm/);
    await settled(() => expect(chip('song1')?.textContent).toMatch(/bpm/));
  });

  it('is up to date at once when opened, also just after another picker was closed, which reads no more', async () => {
    const { reads } = library(() => new Promise(() => {}));
    open(); await lib.importFiles([file('song1')]); close(); // in the middle of the pause
    const before = reads.mock.calls.length;
    await lib.importFiles([file('song2')]); await new Promise((r) => setTimeout(r, 2 * REFRESH_MS));
    expect(reads.mock.calls.length).toBe(before);
    open(); await act(async () => { await Promise.resolve(); });
    expect(reads.mock.calls.length).toBe(before + 1);
    await vi.waitFor(() => expect(rows()).toHaveLength(2), { timeout: REFRESH_MS / 2, interval: 5 });
  });

  it('adds the song the finger went down on, though others were listed above it meanwhile', async () => {
    library(() => new Promise(() => {}));
    await openMine(); await lib.importFiles([file('song5')]);
    await settled(() => expect(row('song5')).toBeTruthy());
    const button = row('song5')!.querySelector<HTMLElement>('.mp-add')!; // a finger is on it
    await lib.importFiles([file('song1'), file('song2')]);
    await settled(() => expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['song1', 'song2', 'song5']));
    act(() => button.click());
    await settled(() => expect([...host.querySelectorAll('.mp-qrow b')].map((b) => b.textContent)).toEqual(['song5']));
  });

  it('turns a spinner only on the song that is being read, not on those that wait', async () => {
    library((_, progress) => { progress(0.4, 'beats'); return new Promise(() => {}); });
    await openMine(); await lib.importFiles(['song1', 'song2', 'song3'].map(file));
    await settled(() => expect(chip('song1')?.textContent).toContain('40%'));
    expect(chip('song1')?.querySelector('.ui-spinner')).toBeTruthy();
    for (const n of ['song2', 'song3']) { expect(chip(n)?.textContent).toBe('queued'); expect(chip(n)?.querySelector('.ui-spinner')).toBeNull(); }
  });
});
