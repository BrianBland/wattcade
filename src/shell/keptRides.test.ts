// @vitest-environment jsdom
// The page ends in the middle of a ride: what the next launch finds, on the real services and stores. A page here is a fresh copy
// of the modules; what outlives it is storage, and its locks end with it.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, Profile, SessionRecord } from '../contracts';
import { createGameSession, type GameSession } from '../core';
import { TimelineInput } from '../core/inputs';
import { testProfile, testRecord, testSamples } from '../core/testProfile';
import { TuningRegistry } from '../core/tuning';
import { allGames, getGame } from '../games/registry';
import { synthTimeline } from '../media/synth/queue';
import { SessionStore } from '../progression';
import type { Credit } from './saveAgain';

vi.setConfig({ testTimeout: 20_000 }); // two seconds for some (a failing save), more on a busy machine
type Services = typeof import('./services');
const KEY = 'wattcade.pendingRide';
const kept = () => Object.keys(localStorage).filter((k) => k.startsWith(KEY) && !k.includes('/')), partsOf = (k: string) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}/`)).length;
/** The ride as it would be read: its entry, and before that the parts the entry knows of. */
const copy = (k = kept()[0]!): SessionRecord => {
  const { parts, ...r } = JSON.parse(localStorage.getItem(k)!) as SessionRecord & { parts: number };
  for (let i = parts - 1; i >= 0; i--) { const p = JSON.parse(localStorage.getItem(`${k}/${i}`)!) as SessionRecord; r.samples.unshift(...p.samples); r.events.unshift(...p.events); }
  return r;
};

/** Locks as the browser has them: one page at a time, in the order they were asked for, and all let go when the page ends. */
interface Page { s: Services; dead: boolean; end(): void; gone: Promise<void> }
let page: Page;
const lines = new Map<string, Promise<unknown>>();
const locks = { request: (name: string, job: () => Promise<unknown>) => {
  const asked = page, run = (lines.get(name) ?? Promise.resolve()).then(() => (asked.dead ? new Promise(() => {}) : job()));
  lines.set(name, Promise.race([run.catch(() => {}), asked.gone])); return run;
} };
async function open(): Promise<Page> {
  let end = () => {}; const gone = new Promise<void>((r) => { end = r; });
  vi.resetModules();
  page = { s: undefined as never, dead: false, gone, end() { this.dead = true; end(); } };
  page.s = await import('./services'); return page;
}
/** The page is gone without a word, and the app is opened again. What it says about the rides it finds: */
async function relaunch(rides: number): Promise<Credit[]> { page.end(); vi.clearAllTimers(); await open(); return launch(rides); }
async function launch(rides: number): Promise<Credit[]> {
  const got: Credit[] = [], { s } = page; let busy = 0, tried = 0;
  s.takePendingRide(async (r) => { busy++; expect(busy).toBe(1); try { const c = await s.creditRide(r, null); if (c) got.push(c); } finally { busy--; tried++; } });
  await until(() => tried === rides); return got;
}
/** Also gives what should not happen the time to happen. */
const until = async (done: () => boolean) => { for (let i = 0; i < 500 && !done(); i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 40)); expect(done()).toBe(true); };

beforeAll(async () => { await open(); }, 120_000); // transforms every game once
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks }));
  localStorage.clear(); lines.clear(); vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { page.s.abandonSession(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A game under way, on what counts as a real bike. */
function start(p: Profile, { seconds = 150, real = true, id = 'penrose' } = {}): GameSession {
  const x = page.s.startSession(getGame(id)!, p, () => {}) as GameSession;
  if (real) x.fakeBike = undefined;
  x.step(seconds * 30); return x;
}
const wait = (s: number) => vi.advanceTimersByTime(s * 1000);
const saved = async (p: Profile) => {
  const now = (await page.s.listProfiles()).find((x) => x.id === p.id)!;
  return { rides: (await new SessionStore().list(p.id)).map((r) => [r.gameId, r.durationS, r.stats.kj, r.gameSummary]), xp: now.xp, lifetime: now.lifetime, counters: now.counters, power: JSON.parse(JSON.stringify(now.power ?? null, (k, v) => (k === 'at' || k === 'lastRideAt' ? 0 : v))) as unknown, achievements: now.achievements };
};
/** What a rider has who pressed End ride at that moment. */
async function endedAt(seconds: number) { const p = await page.s.createProfile('Easy'); start(p, { seconds }); await page.s.finishSession(p); return saved(p); }

describe('a game ride', () => {
  it('is credited at the next launch as if it had ended at the last checkpoint', async () => {
    const p = await page.s.createProfile('T'), x = start(p); wait(20); x.step(45 * 30); wait(20); x.step(10 * 30);
    const got = await relaunch(1);
    expect(got).toHaveLength(1); expect(got[0]!.record.durationS).toBeCloseTo(195, 0); expect(got[0]!.award.xpGained).toBeGreaterThan(0);
    expect(await saved(p)).toEqual(await endedAt(195)); expect(kept()).toEqual([]);
    expect(await relaunch(0)).toEqual([]);
  });
  it.each(['pagehide', 'visibilitychange'])('is kept to the second on %s', async (type) => {
    const x = start(await page.s.createProfile('T')); wait(20); x.step(7 * 30);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); (type === 'pagehide' ? window : document).dispatchEvent(new Event(type));
    expect(copy().durationS).toBeCloseTo(157, 0);
  });
  it('is not written again while it stands still', async () => {
    const x = start(await page.s.createProfile('T')), set = vi.spyOn(Storage.prototype, 'setItem');
    wait(20); expect(set).toHaveBeenCalledTimes(1);
    x.pause(); wait(600); window.dispatchEvent(new Event('pagehide')); expect(set).toHaveBeenCalledTimes(1);
    x.resume(); x.step(60); wait(20); expect(set).toHaveBeenCalledTimes(2);
  });
  it('costs no more to keep after an hour than at the start: what was written once is not written again', async () => {
    const p = await page.s.createProfile('T'), x = start(p, { id: 'dungeon' }); const set = vi.spyOn(Storage.prototype, 'setItem'); wait(20);
    for (let s = 0; s < 900; s += 20) { x.step(600); wait(20); }
    const written = set.mock.calls.map(([, v]) => v.length), whole = JSON.stringify(copy()).length;
    expect(copy()).toEqual(x.record()); expect(partsOf(kept()[0]!)).toBeGreaterThan(2);
    expect(whole).toBeGreaterThan(100_000); expect(Math.max(...written)).toBeLessThan(50_000);
    expect((await relaunch(1))[0]!.record.samples).toHaveLength(1050); expect(localStorage.length).toBe(0);
  });
  it('is still one ride after a live update of the game', async () => {
    const x = start(await page.s.createProfile('T')); wait(20); const { id } = copy();
    x.swapSim(getGame('penrose')!, undefined); x.step(30 * 30); wait(20);
    expect(kept()).toHaveLength(1); expect(copy().id).toBe(id); expect(copy()).toEqual(x.record()); expect(copy().durationS).toBeCloseTo(180, 0);
  });
  it('leaves the copy before it when storage is full, and the ride goes on; with room again it is whole', async () => {
    const x = start(await page.s.createProfile('T')); wait(20); const first = copy();
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    x.step(30 * 30); wait(20); expect(set).toHaveBeenCalledTimes(1); expect(copy()).toEqual(first);
    set.mockRestore(); x.step(180 * 30); wait(20); expect(copy()).toEqual(x.record()); expect(partsOf(kept()[0]!)).toBe(1);
    const then = copy(), room = Storage.prototype.setItem; // room for a part, and none for the entry
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) { if (!k.includes('/')) throw new DOMException('full', 'QuotaExceededError'); room.call(this, k, v); });
    x.step(320 * 30); wait(20); expect(partsOf(kept()[0]!)).toBe(2); expect(copy()).toEqual(then);
    vi.restoreAllMocks(); x.step(5 * 30); wait(20); expect(copy()).toEqual(x.record());
  });
  it.each([['a', 1], ['ł', 2]])('leaves room for settings, however long the ride (%s)', async (letter, bytes) => {
    const p = await page.s.createProfile('T'), k = await import('./keptRides'), size = () => Object.keys(localStorage).reduce((n, key) => n + localStorage.getItem(key)!.length * bytes, 0);
    const ride = { ...testRecord({ id: 'long-1', profileId: p.id, gameId: 'starfighter', durationS: 0 }), samples: [] as SessionRecord['samples'], events: [] as SessionRecord['events'] };
    let last = ride.durationS, stood = 0;
    for (let m = 1; m <= 60; m++) { // 100 kB a time
      for (let i = 0; i < 310; i++) ride.events.push({ t: m, type: letter.repeat(320 / bytes) });
      k.keepRide({ ...ride, durationS: m }); const now = copy(`${KEY}.long-1`); expect(now.events).toEqual(ride.events.slice(0, now.durationS * 310));
      if (now.durationS === last) stood++; last = now.durationS;
    }
    expect(stood).toBeGreaterThan(10); expect(size()).toBeGreaterThan(3_800_000); expect(size()).toBeLessThanOrEqual(4_000_000);
    k.dropRide('long-1'); expect(localStorage.length).toBe(0); k.keepRide({ ...ride, id: `next-${bytes}`, events: [], durationS: 5 }); expect(kept()).toHaveLength(1); // and it is free again
  });
  it('is kept by the rules of the warm-up only: real devices, real time, two minutes of pedaling, and under way', async () => {
    const p = await page.s.createProfile('T'), none = () => { wait(20); expect(kept()).toEqual([]); page.s.abandonSession(); };
    start(p, { real: false }); none();
    start(p, { seconds: 110 }); none();
    const x = start(p); x.sim.inMenu = () => true; none();
    start(p); page.s.debugActions.setTimeScale(4); none();
    start(p); wait(20); expect(kept()).toHaveLength(1);
  });
  it('is gone from the copies once it is saved, or left before riding', async () => {
    let p = await page.s.createProfile('T');
    start(p); wait(20); expect(kept()).toHaveLength(1); p = (await page.s.finishSession(p)).profile; expect(kept()).toEqual([]);
    start(p); wait(20); expect(kept()).toHaveLength(1); page.s.abandonSession(); expect(kept()).toEqual([]);
    wait(60); window.dispatchEvent(new Event('pagehide')); expect(kept()).toEqual([]);
    const before = await saved(p); expect(await relaunch(0)).toEqual([]); expect(await saved(p)).toEqual(before);
  });
});

describe('a ride is never paid twice', () => {
  it('when the page ends after the ride is paid and before its copy is gone', async () => {
    const p = await page.s.createProfile('T'); start(p); wait(20); const k = kept()[0]!, raw = localStorage.getItem(k)!;
    await page.s.finishSession(p); const once = await saved(p);
    localStorage.setItem(k, raw); await relaunch(1);
    expect(await saved(p)).toEqual(once); expect(kept()).toEqual([]);
  });
  it('and it is paid when the page ends between the ride and its XP', async () => {
    const p = await page.s.createProfile('T'); start(p); wait(20); await new SessionStore().save(copy());
    expect(await relaunch(1)).toHaveLength(1); expect(await saved(p)).toEqual(await endedAt(150));
  });
  it('by a second tab: it waits for the page that rides', async () => {
    const p = await page.s.createProfile('T'), first = page; start(p); wait(20);
    await open(); const second = page, got = await launch(0); expect(got).toEqual([]);
    page = first; await first.s.finishSession(p); const once = await saved(p); first.end(); await until(() => true);
    page = second; expect(got).toEqual([]); expect(await saved(p)).toEqual(once);
  });
  it('by a second tab, which takes the ride over if the first page ends', async () => {
    const p = await page.s.createProfile('T'), first = page; start(p); wait(20);
    await open(); const got = await launch(0); expect(got).toEqual([]);
    first.end(); vi.clearAllTimers(); await until(() => got.length === 1);
    expect(got).toHaveLength(1); expect(await saved(p)).toEqual(await endedAt(150));
  });
});

const warmup = (p: Profile): SessionRecord => testRecord({ id: 'warmup-1000', profileId: p.id, gameId: 'warmup', startedAt: 1000, samples: testSamples(600, 150) }, { kj: 90 });
describe('what waits together', () => {
  it('a warm-up and the game after it: both are credited, one at a time, oldest first', async () => {
    const p = await page.s.createProfile('T'), w = warmup(p); (await import('./keptRides')).keepWarmup(w);
    start(p); wait(20); expect(kept()).toHaveLength(2);
    const got = await relaunch(2); expect(got.map((c) => c.record.gameId)).toEqual(['warmup', 'penrose']);
    expect((await saved(p)).xp).toBe(p.xp + got[0]!.award.xpGained + got[1]!.award.xpGained); expect((await saved(p)).lifetime.sessions).toBe(2);
  });
  it('rides of two riders: each gets their own', async () => {
    const a = await page.s.createProfile('A'), b = await page.s.createProfile('B'); (await import('./keptRides')).keepWarmup(warmup(a));
    start(b); wait(20); await relaunch(2);
    expect((await saved(a)).rides.map((r) => r[0])).toEqual(['warmup']); expect((await saved(b)).rides.map((r) => r[0])).toEqual(['penrose']);
  });
  it('a ride that can not be saved at the next launch either is still there at the one after, whole', async () => {
    const p = await page.s.createProfile('T'); start(p, { seconds: 400 }); wait(20); const ride = copy();
    const transaction = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = () => { throw new DOMException('lost', 'UnknownError'); };
    try { expect(await relaunch(1)).toEqual([]); } finally { IDBDatabase.prototype.transaction = transaction; }
    expect(kept()).toHaveLength(1); expect(copy()).toEqual(ride);
    const set = vi.spyOn(Storage.prototype, 'setItem'); // it stays where it is: at no moment is there no copy
    expect((await relaunch(1)).map((c) => c.record)).toEqual([ride]); expect((await saved(p)).lifetime.sessions).toBe(1); expect(localStorage.length).toBe(0); expect(set).not.toHaveBeenCalled();
  });
  it('a ride whose save failed: it outlives the page, whole', async () => {
    const p = await page.s.createProfile('T'), x = start(p); wait(20); x.step(15 * 30);
    const transaction = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = () => { throw new DOMException('lost', 'UnknownError'); };
    try { await expect(page.s.finishSession(p)).rejects.toThrow(); } finally { IDBDatabase.prototype.transaction = transaction; }
    expect(copy().durationS).toBeCloseTo(165, 0); expect(await relaunch(1)).toHaveLength(1);
    expect(await saved(p)).toEqual(await endedAt(165)); expect(kept()).toEqual([]);
  });
  it('the one warm-up an earlier version of the app kept', async () => {
    const p = await page.s.createProfile('T'); localStorage.setItem(KEY, JSON.stringify(warmup(p)));
    expect((await relaunch(1)).map((c) => c.record.id)).toEqual(['warmup-1000']); expect(kept()).toEqual([]);
  });
  it('what can not be read, or has no rider any more, goes away', async () => {
    const p = await page.s.createProfile('T'); localStorage.setItem(KEY, '7'); localStorage.setItem(`${KEY}.a-1`, '{"id":"a-1"}'); localStorage.setItem(`${KEY}.b-2`, '{"id":"b-');
    localStorage.setItem(`${KEY}.warmup-1000`, JSON.stringify(warmup({ ...p, id: 'p_gone' })));
    expect(await relaunch(1)).toEqual([]); expect(kept()).toEqual([]); // the one without a rider is tried
  });
  it('a warm-up whose save failed, the next warm-up and a game', async () => {
    const p = await page.s.createProfile('T'), k = await import('./keptRides'), w = warmup(p);
    k.keepRide(w); k.keepWarmup({ ...w, id: 'warmup-2000', startedAt: 2000 }); start(p); wait(20);
    expect((await relaunch(3)).map((c) => c.record.id)).toEqual(['warmup-1000', 'warmup-2000', expect.stringContaining('penrose-')]); expect(localStorage.length).toBe(0);
  });
});
it('a warm-up that ends right after the launch leaves the one of the page before alone', async () => {
  const p = await page.s.createProfile('T'); (await import('./keptRides')).keepWarmup(warmup(p)); page.end(); await open();
  page.s.startLobby(null); const got = launch(1); page.s.stopLobby(); expect((await got).map((c) => c.record.id)).toEqual(['warmup-1000']);
});
it('the running warm-up is kept under the name it always had, and not after it ended', async () => {
  const p = await page.s.createProfile('T'), x = page.s.startLobby(p) as GameSession; x.fakeBike = undefined; x.step(150 * 30); page.s.checkpointLobby();
  expect(kept()).toEqual([KEY]); expect(copy().durationS).toBeCloseTo(150, 0);
  const rec = page.s.stopLobby()!; expect(kept()).toEqual([]); await page.s.creditRide(rec, p); expect(kept()).toEqual([]);
});

it('works without Web Locks', async () => {
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: undefined }));
  const p = await page.s.createProfile('T'); start(p); wait(20);
  expect(await relaunch(1)).toHaveLength(1); expect(await saved(p)).toEqual(await endedAt(150));
});

it.each(allGames.map((g) => [g.id, g] as [string, GameModule]))('%s: a record asked for in mid-ride is what End ride gives then, and asking changes nothing', async (_, game) => {
  const ride = () => createGameSession({ game, profile: testProfile(), input: new TimelineInput(undefined), seed: 7, fake: { script: 'z2' }, tuningRegistry: new TuningRegistry({ profileId: 'x', storage: null }), simOpts: { autopilot: true },
    media: game.requires?.media?.length ? { timeline: synthTimeline({ style: 'edm', songs: 1 }) } : undefined });
  const asked = ride(), plain = ride(), { keepRide } = await import('./keptRides'); let mid = asked.record();
  for (let s = 0; s < 150; s += 10) { asked.step(300); plain.step(300); mid = asked.record(); keepRide(mid); }
  expect(kept()).toHaveLength(1); expect(copy()).toEqual(mid);
  const json = (r: SessionRecord) => ({ ...(JSON.parse(JSON.stringify(r)) as SessionRecord), id: '', startedAt: 0 }), now = json(mid), end = plain.finish();
  expect(now).toEqual(json(end)); expect(json(asked.finish())).toEqual(now); expect(mid.id).toBe(asked.record().id);
});
