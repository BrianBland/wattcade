// @vitest-environment jsdom
// A version server or a feed that takes the request and answers late or never (half-dead Wi-Fi): a start waits so long and no longer.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';
import type { Layers } from './feed';
import type { LiveManifest, LiveVersion } from './types';
import type { LiveStore as Store } from './store';

const profile = { id: 'p1', gameData: {} } as unknown as Profile;
const mod = (name: string, snapshotFormat = 1) => ({ id: 'g', title: name, snapshotFormat, createSim: () => name, loadRenderer: async () => name }) as unknown as GameModule;
const builtIn = mod('built-in');
const version = (sha: string) => ({ sha, short: sha, message: '', time: 0, base: `https://${sha}.test/`, shell: '', games: { g: { entry: 'g.js' } } }) as unknown as LiveVersion;
const never = <T>() => new Promise<T>(() => {});
const after = <T>(s: number, x: T) => new Promise<T>((r) => setTimeout(() => r(x), s * 1000));

let m: typeof import('./client'), store: Store;
/** What each version answers with, set per test (nothing set: it never answers). */
let modules: Record<string, Promise<GameModule>>, manifests: Record<string, Promise<LiveManifest>>;
const pin = (pins: Partial<Layers>) => store.setPins('g', { sim: null, render: null, tuning: null, ...pins });
/** Start the game: what it got, and after how many seconds. */
async function start() {
  const t0 = performance.now(); let s = -1;
  const run = m.resolveLiveRun(builtIn, profile).then((r) => { s = (performance.now() - t0) / 1000; return r!; });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s).toBeGreaterThanOrEqual(0); // it ended at all
  const r = await run;
  return { s, layers: r.layers, notes: r.notes, logic: r.sim.createSim(null as never), art: r.render.title, tuning: r.tuning };
}

beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers(); localStorage.clear();
  m = await import('./client'); store = new (await import('./store')).LiveStore('p1');
  modules = {}; manifests = {};
  vi.spyOn(m.live, 'module').mockImplementation((v) => (modules[v.sha] ??= never()));
  vi.spyOn(m.live, 'manifest').mockImplementation((v) => (manifests[v.sha] ??= never()));
  m.live.feed = { versions: ['v1', 'v2', 'v3'].map(version) };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const BUILT_IN = { sim: null, render: null, tuning: null };

it('a version server that never answers: the built-in game after 7.5 s, at once from then on, and the pin stays', async () => {
  pin({ sim: 'v1', render: 'v1' });
  const first = await start();
  expect(first.s).toBeCloseTo(7.5, 1);
  expect(first).toMatchObject({ layers: BUILT_IN, logic: 'built-in', art: 'built-in' });
  expect(first.notes).toEqual(["Logic v1 didn't load (no answer): using the built-in one", "Art v1 didn't load (no answer): using the built-in one"]);
  expect((await start()).s).toBeCloseTo(0, 1);
  expect(store.game('g').pins).toEqual({ sim: 'v1', render: 'v1', tuning: null });
});

it('a version that comes after the start gave up is used by the next one', async () => {
  pin({ sim: 'v1', render: 'v1' }); modules.v1 = after(30, mod('v1'));
  expect((await start()).layers).toEqual(BUILT_IN); // (30 s pass in here)
  expect(await start()).toMatchObject({ layers: { sim: 'v1', render: 'v1' }, logic: 'v1', art: 'v1', notes: [] });
});

it.each([0, 3, 7.3])('a version that answers after %s s is used', async (s) => {
  pin({ sim: 'v1', render: 'v1', tuning: 'v1' });
  modules.v1 = after(s, mod('v1')); manifests.v1 = after(s, { tuning: { g: { speed: { d: 5 } } } } as unknown as LiveManifest);
  const got = await start();
  expect(got.s).toBeCloseTo(s, 1);
  expect(got).toMatchObject({ layers: { sim: 'v1', render: 'v1', tuning: 'v1' }, logic: 'v1', art: 'v1', tuning: { speed: { d: 5 } }, notes: [] });
});

it('layers from three silent versions are waited for once, not one after the other', async () => {
  pin({ sim: 'v1', render: 'v2', tuning: 'v3' });
  const got = await start();
  expect(got.s).toBeCloseTo(7.5, 1);
  expect(got.layers).toEqual(BUILT_IN); expect(got.notes).toHaveLength(3);
});

it('late logic leaves the art as a failed download would: kept if it draws the same snapshots, else built-in too', async () => {
  pin({ sim: 'v1', render: 'v2' });
  modules.v2 = after(0, mod('v2'));
  expect(await start()).toMatchObject({ layers: { sim: null, render: 'v2' }, logic: 'built-in', art: 'v2' });
  modules.v2 = after(0, mod('v2', 2));
  expect(await start()).toMatchObject({ layers: BUILT_IN, logic: 'built-in', art: 'built-in' });
});

it('late art of another snapshot format: the logic draws with its own art', async () => {
  pin({ sim: 'v1', render: 'v2' }); modules.v1 = after(0, mod('v1', 2));
  expect(await start()).toMatchObject({ layers: { sim: 'v1', render: 'v1' }, logic: 'v1', art: 'v1' });
});

it('a silent feed costs a start only what is left of its 4 s, and is asked again until it answers', async () => {
  let answers = false;
  vi.stubGlobal('AbortSignal', { timeout: (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(new Error('timed out')), ms); return c.signal; } });
  vi.stubGlobal('fetch', (_url: string, { signal }: { signal: AbortSignal }) => (answers ? Promise.resolve(new Response(JSON.stringify({ versions: [version('v1')] })))
    : new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); })));
  m.live.feed = null; pin({ render: 'v1' }); modules.v1 = after(0, mod('v1'));
  m.live.setEnabled(true); // the rider is picked: the feed is asked for
  await vi.advanceTimersByTimeAsync(3000);
  let r: import('./client').LiveRun | null = null; void m.resolveLiveRun(builtIn, profile).then((x) => { r = x; });
  await vi.advanceTimersByTimeAsync(900); expect(r).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(r!.render).toBe(builtIn); expect(r!.notes).toEqual(["Art v1 didn't load (no list of versions): using the built-in one"]);
  r = null; void m.resolveLiveRun(builtIn, profile).then((x) => { r = x; });
  await vi.advanceTimersByTimeAsync(1); expect(r).not.toBeNull(); // the next start doesn't wait again
  answers = true; await vi.advanceTimersByTimeAsync(60_000);
  expect(await start()).toMatchObject({ s: 0, layers: { render: 'v1' }, notes: [] });
  m.live.setEnabled(false);
});
