import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore, del, entries, get, set } from 'idb-keyval';
import { SessionStore } from './stores';
import { testRecord, testSamples } from '../core/testProfile';
import { ridesByGame } from '../shell/arcade';

const DAY = 86400_000, OLD = Date.now() - 30 * DAY;
let dbs = 0;
/** A store with `n` month-old rides for rider p, and the raw database under it (what an older version of the app sees). */
async function setup(n: number) {
  const name = `summaries-${dbs++}`, store = new SessionStore(name), raw = createStore(name, 'kv');
  const ride = (i: number, over = {}, stats = {}) => testRecord({ id: `ride${i}`, profileId: 'p', gameId: i % 3 ? 'dungeon' : 'hamster', startedAt: OLD + i, durationS: 600.1 + i, samples: testSamples(5), ...over }, { kj: 90.7 + i, ...stats });
  for (let i = 0; i < n; i++) await store.save(ride(i));
  const rows = async () => (await entries<string, any>(raw)).filter(([k]) => k.startsWith('r:'));
  return { name, store, raw, ride, rows, keyOf: (startedAt: number, i: number) => `s:p:${String(startedAt).padStart(15, '0')}:ride${i}` };
}
/** The totals the menu shows must be the ones the rides themselves add up to. */
const expectTrue = async (store: SessionStore) => {
  const shown = ridesByGame(await store.summaries('p'));
  expect(shown).toEqual(ridesByGame(await store.list('p')));
  return shown;
};
/** Rides read in full while `fn` runs. */
async function ridesRead(fn: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(IDBObjectStore.prototype, 'get');
  try { await fn(); return spy.mock.calls.filter(([k]) => String(k).startsWith('s:')).length; } finally { spy.mockRestore(); }
}
/** From now on, storing a summary fails the way a full disk does: the whole transaction is thrown away. */
function fillDisk() {
  const put = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v, k) {
    const q = put.call(this, v, k);
    if (String(k).startsWith('r:')) this.transaction.abort();
    return q;
  });
}
afterEach(() => { vi.restoreAllMocks(); });

describe('ride summaries', () => {
  it('reads each ride in full once, then only its summary', async () => {
    const { store } = await setup(40);
    expect(await ridesRead(() => store.summaries('p'))).toBe(40);
    expect(await ridesRead(() => store.summaries('p'))).toBe(0);
    expect((await expectTrue(store)).hamster.rides).toBe(14);
    expect((await store.summaries('p')).map((r) => r.durationS)).toEqual((await store.list('p')).map((r) => r.durationS));
    expect(await store.summaries('nobody')).toEqual([]);
  });
  it('a ride saved again, or trimmed past the last 200, takes its summary with it', async () => {
    const { store, ride, rows } = await setup(200);
    await store.summaries('p');
    await store.save(ride(199, { durationS: 9999 }));
    expect((await expectTrue(store)).dungeon.seconds).toBeGreaterThan(9999);
    await store.save(ride(200)); await store.save(ride(201));
    expect(await rows()).toHaveLength(198);
    expect(await ridesRead(() => store.summaries('p'))).toBe(2);
    await expectTrue(store);
  });
  it('an older version of the app rewriting a recent ride or trimming an old one leaves no wrong total', async () => {
    const { store, raw, ride, rows, keyOf } = await setup(3);
    const now = Date.now() - 60_000;
    await store.save(ride(3, { startedAt: now }));
    await store.summaries('p');
    await set(keyOf(now, 3), ride(3, { startedAt: now, durationS: 5000 }), raw);
    await del(keyOf(OLD, 0), raw);
    const shown = await expectTrue(store);
    expect(shown.hamster).toMatchObject({ rides: 1, seconds: 5000 });
    expect((await rows()).map(([k]) => k)).toEqual([1, 2].map((i) => `r:${keyOf(OLD + i, i)}`));
  });
  it('damaged summaries are read again and repaired', async () => {
    const { store, raw, rows } = await setup(5);
    await store.summaries('p');
    const good = await rows(), bad = [null, 'x', {}, { gameId: 'dungeon', durationS: NaN, stats: { kj: 1 } }, { gameId: 'dungeon', durationS: 1 }];
    for (const [i, [k]] of good.entries()) await set(k, bad[i], raw);
    await expectTrue(store);
    expect(await rows()).toEqual(good);
  });
  it('a full disk costs neither a ride nor the totals', async () => {
    const { store, ride, rows } = await setup(80), full = fillDisk();
    await expectTrue(store); expect(await rows()).toEqual([]);
    await store.save(ride(5, { durationS: 80_000 })); await store.save(ride(80));
    expect((await expectTrue(store)).dungeon).toMatchObject({ rides: 54 });
    expect((await store.summaries('p')).some((r) => r.durationS === 80_000)).toBe(true);
    full.mockRestore();
    await expectTrue(store); expect(await rows()).toHaveLength(81);
  });
  it('a ride saved in one tab while another reads the rides never keeps the old summary', async () => {
    const { name, store, ride } = await setup(40), other = new SessionStore(name);
    for (let i = 0; i < 40; i += 5) {
      const reading = store.summaries('p');
      for (let j = 0; j < i; j++) await Promise.resolve();
      await other.save(ride(i, { durationS: 5000 + i })); await other.save(ride(39 - i, { durationS: 6000 + i }));
      await reading; await expectTrue(store);
    }
  });
  it('keeps the id a ride was saved under, so a later rename still applies', async () => {
    const { store, raw, ride, keyOf } = await setup(0);
    await store.save(ride(1, { gameId: 'wattsurf' }));
    for (let i = 0; i < 2; i++) expect((await expectTrue(store)).cadenza.rides).toBe(1);
    expect(await get(`r:${keyOf(OLD + 1, 1)}`, raw)).toMatchObject({ gameId: 'wattsurf' });
  });
});
