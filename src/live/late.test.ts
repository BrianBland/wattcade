// @vitest-environment jsdom
// A version server or a feed that takes the request and answers late or never (half-dead Wi-Fi): a start waits so long and no longer.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';
import type { Layers } from './feed';
import type { LiveManifest, LiveVersion } from './types';
import type { LiveStore as Store } from './store';

const profile = { id: 'p1', gameData: {} } as unknown as Profile;
const mod = (name: string, snapshotFormat = 1, renderer: () => Promise<unknown> = async () => ({})) => ({ id: 'g', title: name, snapshotFormat, createSim: () => name, loadRenderer: renderer }) as unknown as GameModule;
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

/** Load the art of what a start got, as the road and the game screen do: null, or why it gave up and after how many seconds. */
async function draw() {
  const run = m.resolveLiveRun(builtIn, profile); await vi.advanceTimersByTimeAsync(10);
  const { render } = (await run)!, t0 = performance.now();
  const end = render.loadRenderer().then((r) => r.ready?.()).then(() => null, (e: Error) => ({ s: Math.round((performance.now() - t0) / 1000), why: e.message }));
  await vi.advanceTimersByTimeAsync(130_000);
  return end;
}
const NOTE = "Art v1 didn't load (no answer): using the built-in one";

it.each([
  ['drawing code', 30, (t: Promise<unknown>) => t], ['pictures', 90, async (t: Promise<unknown>) => ({ ready: () => t })],
])('%s that never comes: gives up after %s s, and the next starts have the built-in art until it does', async (_what, limit, renderer) => {
  let come!: (x: unknown) => void; const silent = new Promise((r) => { come = r; });
  pin({ sim: 'v1', render: 'v1' }); modules.v1 = after(0, mod('v1', 1, () => renderer(silent)));
  expect(await draw()).toMatchObject({ s: limit, why: expect.stringContaining("didn't load") });
  expect(await start()).toMatchObject({ layers: { sim: 'v1', render: null }, logic: 'v1', art: 'built-in', notes: [NOTE] });
  come({}); await vi.advanceTimersByTimeAsync(0);
  expect(await start()).toMatchObject({ layers: { sim: 'v1', render: 'v1' }, art: 'v1', notes: [] });
});

it('late art that the logic cannot do without: all built-in, never a mix that draws the wrong snapshots', async () => {
  modules.v1 = after(0, mod('v1', 2, never)); modules.v2 = after(0, mod('v2', 3));
  for (const pins of [{ sim: 'v1', render: 'v1' }, { sim: 'v1' }, { sim: 'v1', render: 'v2' }]) {
    pin(pins);
    if (pins.render !== 'v2') await draw();
    expect(await start()).toMatchObject({ layers: BUILT_IN, logic: 'built-in', art: 'built-in' });
  }
});

it('art that comes in time, or fails by itself, does as before', async () => {
  let ready = 0;
  pin({ render: 'v1' }); modules.v1 = after(0, mod('v1', 1, async () => { await after(20, 0); return { ready: () => after(60, ready++) }; }));
  expect(await draw()).toBeNull(); expect(ready).toBe(1);
  modules.v1 = after(0, mod('v1', 1, () => Promise.reject(new Error('404'))));
  expect(await draw()).toMatchObject({ s: 0, why: '404' });
  expect((await start()).art).toBe('v1');
});

it('a warm-up that waits for a silent server ends too', async () => {
  pin({ render: 'v1' }); modules.v1 = after(0, mod('v1', 1, async () => ({ prepare: never })));
  const run = m.resolveLiveRun(builtIn, profile); await vi.advanceTimersByTimeAsync(10);
  const renderer = await (await run)!.render.loadRenderer();
  let ended = ''; renderer.prepare!({})!.catch(() => { ended = `after ${Math.round((performance.now() - t0) / 1000)} s`; }); const t0 = performance.now();
  await vi.advanceTimersByTimeAsync(130_000);
  expect(ended).toBe('after 90 s');
});
