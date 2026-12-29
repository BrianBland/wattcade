// A finished ride whose save fails, on the real services and stores: saved and paid once, whatever went wrong on the way.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Profile, SessionRecord } from '../contracts';
import { testRecord, testSamples } from '../core/testProfile';
import { SessionStore } from '../progression';
import { onLateRide, patiently, RideWaits, waiting, type Credit } from './saveAgain';

let s: typeof import('./services');
beforeAll(async () => { s = await import('./services'); }, 120_000); // transforms every game once, as in savedSetup.test.ts

/** What storage does with the next calls that open a transaction for writing: 'lost' has no connection, 'full' takes nothing,
 *  'landed' writes and then says it failed. After those it works. */
let late: Credit[] = []; onLateRide((c) => { late.push(c); });
let trouble: ('lost' | 'full' | 'landed' | 'ok')[] = [], tries = 0;
const transaction = IDBDatabase.prototype.transaction;
beforeEach(() => {
  trouble = []; tries = 0; waiting.length = 0; late = []; vi.spyOn(console, 'warn').mockImplementation(() => {});
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...a: any[]) {
    if (a[1] !== 'readwrite') return transaction.apply(this, a as never);
    tries++;
    const now = trouble.shift();
    if (now === 'lost') throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError');
    const tx = transaction.apply(this, a as never);
    if (now === 'full') queueMicrotask(() => tx.abort());
    if (now === 'landed') Object.defineProperty(tx, 'oncomplete', { set: () => tx.addEventListener('complete', () => (tx.onabort as () => void)()) });
    return tx;
  } as never;
});
afterEach(() => { IDBDatabase.prototype.transaction = transaction; vi.restoreAllMocks(); });

let n = 0;
const ALWAYS = (what: 'lost' | 'full') => Array<typeof what>(400).fill(what);
/** 10 min of riding on a real bike. */
const ride = (p: Profile, gameId = 'warmup'): SessionRecord => { const startedAt = 1e12 + ++n * 1e6; return testRecord({ id: `${gameId}-${startedAt}`, profileId: p.id, gameId, startedAt, samples: testSamples(600, 150 + n) }, { kj: 90 }); };
const saved = async (p: Profile) => {
  const now = (await s.listProfiles()).find((x) => x.id === p.id)!;
  return { rides: (await new SessionStore().list(p.id)).map((r) => r.id).reverse(), xp: now.xp, lifetime: now.lifetime, counters: now.counters, power: now.power?.rides, achievements: now.achievements };
};
/** The same for a rider whose saves all went well. */
const untroubled = async (...rides: SessionRecord[]) => { const kept = waiting.splice(0); let p = await s.createProfile('Easy'); for (const r of rides) p = (await s.creditRide({ ...r, profileId: p.id }, p))!.profile; waiting.push(...kept); return saved(p); };

it.each([
  ['the connection is lost before', ['lost']], ['the connection stays lost for a while', ['lost', 'lost', 'lost']], ['between the ride and its XP', ['ok', 'lost']], ['at each step', ['lost', 'ok', 'lost']],
  ['a write is refused', ['full', 'ok', 'full']], ['the ride landed but was reported as failed', ['landed']], ['the XP landed but was reported as failed', ['ok', 'landed']], ['both', ['landed', 'landed', 'landed', 'landed']],
] as [string, typeof trouble][])('saves and pays a ride once when %s', async (_, what) => {
  const p = await s.createProfile('T'), r = ride(p); trouble = what;
  const credit = (await s.creditRide(r, p))!;
  expect(trouble).toEqual([]);
  expect(await saved(p)).toEqual(await untroubled(r));
  expect(credit.award.xpGained).toBeGreaterThan(100); expect(credit.profile.xp).toBe(p.xp + credit.award.xpGained); expect(waiting).toEqual([]);
});

it('does nothing more than before when all goes well: two writes, no pause', async () => {
  const p = await s.createProfile('T'); tries = 0; const wait = vi.spyOn(globalThis, 'setTimeout');
  await s.creditRide(ride(p), p);
  expect(tries).toBe(2); expect(wait.mock.calls.filter(([, ms]) => (ms ?? 0) > 1)).toEqual([]);
});

it('keeps a ride that can not be saved, unpaid, and saves it with the next one, oldest first', async () => {
  const p = await s.createProfile('T'), rides = [ride(p), ride(p, 'dungeon'), ride(p)];
  trouble = ALWAYS('full'); const wait = vi.spyOn(globalThis, 'setTimeout');
  await expect(s.creditRide(rides[0]!, p)).rejects.toBeInstanceOf(RideWaits);
  const waitedMs = wait.mock.calls.reduce((sum, [, ms]) => sum + (ms ?? 0), 0); expect(waitedMs).toBeGreaterThan(1000); expect(waitedMs).toBeLessThan(3000); // nobody waits long for the message
  await expect(s.creditRide(rides[1]!, p)).rejects.toBeInstanceOf(RideWaits);
  expect(late).toEqual([]); expect(waiting.map((w) => w.record)).toEqual(rides.slice(0, 2));
  trouble = []; expect(await saved(p)).toMatchObject({ rides: [], xp: 0 });
  const last = (await s.creditRide(rides[2]!, p))!;
  expect(late.map((c) => c.record)).toEqual(rides.slice(0, 2)); expect(last.record).toBe(rides[2]); expect(waiting).toEqual([]);
  expect(await saved(p)).toEqual(await untroubled(...rides)); expect(last.profile.xp).toBe((await saved(p)).xp);
  late = []; expect(await s.creditRide(null, last.profile)).toBeNull(); expect(late).toEqual([]);
}, 20_000);

it('hands over the rides that made it when a later one still has to wait', async () => {
  const p = await s.createProfile('T'), [a, b] = [ride(p), ride(p)];
  trouble = ALWAYS('lost'); await expect(s.creditRide(a, p)).rejects.toBeInstanceOf(RideWaits);
  trouble = ['ok', 'ok', ...ALWAYS('lost')]; await expect(s.creditRide(b, p)).rejects.toBeInstanceOf(RideWaits);
  trouble = []; expect(late.map((c) => c.record)).toEqual([a]); expect((await saved(p)).xp).toBe(late[0]!.profile.xp);
  expect(await s.creditRide(null, late[0]!.profile)).toBeNull(); // End ride with nothing new to save
  expect(late.map((c) => c.record)).toEqual([a, b]); expect(await saved(p)).toEqual(await untroubled(a, b));
}, 20_000);

it('does not let a ride that can never be saved stand in the way of the next one', async () => {
  const p = await s.createProfile('T'), bad = { ...ride(p), gameSummary: { x: () => {} } as never }, good = ride(p);
  await expect(s.creditRide(bad, p)).rejects.toBeInstanceOf(RideWaits);
  expect((await s.creditRide(good, p))!.record).toBe(good); // and nothing more is said about the first
  expect(waiting.map((w) => w.record)).toEqual([bad]); expect(await saved(p)).toEqual(await untroubled(good));
}, 20_000);

it.each([['as the app still has them', false], ['picked again from the list', true]])('does not pay twice for XP that landed though every try was reported as failed: a rider %s', async (_, again) => {
  const p = await s.createProfile('T'), r = ride(p);
  trouble = ['ok', 'landed', ...ALWAYS('lost')]; await expect(s.creditRide(r, p)).rejects.toBeInstanceOf(RideWaits);
  trouble = []; const now = again ? (await s.listProfiles()).find((x) => x.id === p.id)! : p; expect(now.xp > 0).toBe(again);
  await s.creditRide(null, now);
  expect(await saved(p)).toEqual(await untroubled(r)); expect(late[0]!.profile.xp).toBe((await saved(p)).xp);
}, 20_000);

it('pays each ride to its own rider', async () => {
  const a = await s.createProfile('A'), b = await s.createProfile('B'), [ra, rb] = [ride(a), ride(b)];
  trouble = ALWAYS('lost'); await expect(s.creditRide(ra, a)).rejects.toBeInstanceOf(RideWaits); trouble = [];
  const own = (await s.creditRide(rb, b))!;
  expect(own.profile.id).toBe(b.id); expect(late.map((c) => c.profile.id)).toEqual([a.id]);
  expect(await saved(a)).toEqual(await untroubled(ra)); expect(await saved(b)).toEqual(await untroubled(rb));
}, 20_000);

it('ends a game the same way: the ride is over at once, and kept', async () => {
  const { getGame } = await import('../games/registry');
  const p = await s.createProfile('T'), start = () => { const x = s.startSession(getGame('penrose')!, p, () => {}) as unknown as { loop: { step(n: number): void } }; x.loop.step(130 * 30); };
  start(); trouble = ALWAYS('full');
  const first = s.finishSession(p); expect(s.activeSession()).toBeNull();
  await expect(first).rejects.toBeInstanceOf(RideWaits); expect(waiting).toHaveLength(1); expect(waiting[0]!.real).toBe(false); // the demo bike never feeds the power profile
  trouble = []; start(); const r = await s.finishSession(p);
  expect((await saved(p)).rides).toEqual([late[0]!.record.id, r.record.id]); expect(r.profile.lifetime.sessions).toBe(2); expect(r.profile.power).toBeUndefined();
}, 30_000);

it('shares its pauses between all the steps, and gives up with the last error', async () => {
  let calls = 0; const again = patiently([1, 1]), fails = (k: number) => { const until = calls + k; return async () => { if (calls++ < until) throw new Error(`no ${calls}`); return 'yes'; }; };
  await expect(again(fails(1))).resolves.toBe('yes'); await expect(again(fails(1))).resolves.toBe('yes');
  await expect(again(fails(1))).rejects.toThrow('no 5');
});
