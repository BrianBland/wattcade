import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore, del, get, set } from 'idb-keyval';
import { SessionStore } from './stores';
import { testRecord, testSamples } from '../core/testProfile';
import { lobbyGame, pickerGames } from '../games/registry';
import { ridesByGame } from '../shell/arcade';

const WARMUP = lobbyGame.id, START = Date.now() - 30 * 86400_000;
let dbs = 0;
/** A store with `n` rides for rider p, and the raw database under it (what an older version of the app sees). */
async function setup(n: number) {
  const name = `summaries-${dbs++}`, store = new SessionStore(name), raw = createStore(name, 'kv');
  const ride = (i: number, gameId = i % 3 ? 'dungeon' : 'hamster', durationS = 600.1 + i) => testRecord({ id: `${gameId}-${START + i}`, profileId: 'p', gameId, startedAt: START + i, durationS, samples: testSamples(5) }, { kj: 90.7 + i });
  for (let i = 0; i < n; i++) await store.save(ride(i));
  const kept = () => get<Record<string, any>>('r:p', raw);
  return { name, store, raw, ride, kept, keyOf: (i: number, gameId = i % 3 ? 'dungeon' : 'hamster') => `s:p:${String(START + i).padStart(15, '0')}:${gameId}-${START + i}` };
}
/** The totals the menu shows must be, to the last bit, the ones the rides themselves add up to. */
const expectTrue = async (store: SessionStore) => {
  const shown = ridesByGame(await store.summaries('p', WARMUP));
  expect(shown).toEqual(ridesByGame((await store.list('p')).filter((r) => r.gameId !== WARMUP)));
  return shown;
};
/** Rides read in full by one look at the totals. */
async function ridesRead(store: SessionStore): Promise<number> {
  const spy = vi.spyOn(IDBObjectStore.prototype, 'get');
  try { await store.summaries('p', WARMUP); return spy.mock.calls.filter(([k]) => String(k).startsWith('s:')).length; } finally { spy.mockRestore(); }
}
afterEach(() => { vi.restoreAllMocks(); });

describe('ride summaries', () => {
  it('reads each ride in full once', async () => {
    const { store, ride } = await setup(40);
    expect(await ridesRead(store)).toBe(40);
    expect(await ridesRead(store)).toBe(0);
    expect((await expectTrue(store)).hamster.rides).toBe(14);
    await store.save(ride(40));
    expect(await ridesRead(store)).toBe(1);
    await expectTrue(store);
    expect(await store.summaries('nobody', WARMUP)).toEqual([]);
  });
  it('forgets rides trimmed past the last 200, by this version or an older one', async () => {
    const { store, raw, ride, kept, keyOf } = await setup(200);
    await store.summaries('p', WARMUP);
    await store.save(ride(200)); await store.save(ride(201));
    await del(keyOf(2), raw);
    expect(Object.values(await expectTrue(store)).reduce((n, g) => n + g.rides, 0)).toBe(199);
    expect(await ridesRead(store)).toBe(0);
    expect(Object.keys((await kept())!)).toHaveLength(199);
  });
  it('keeps nothing of warm-ups: the only rides that can be saved twice, and the menu has no card for them', async () => {
    const { store, ride, kept } = await setup(3);
    expect(pickerGames).not.toContain(lobbyGame);
    for (const durationS of [600, 4000]) {
      await store.save(ride(9, WARMUP, durationS));
      expect(Object.keys(await expectTrue(store)).sort()).toEqual(['dungeon', 'hamster']);
      expect(await ridesRead(store)).toBe(0);
      expect(Object.keys((await kept())!)).toHaveLength(3);
    }
  });
  it('reads damaged numbers again and repairs them', async () => {
    const { store, raw, kept } = await setup(5);
    await store.summaries('p', WARMUP);
    const good = (await kept())!, ks = Object.keys(good), bad = [null, 'x', {}, { gameId: 'dungeon', durationS: NaN, stats: { kj: 1 } }, { gameId: 'dungeon', durationS: 1 }];
    for (const value of [Object.fromEntries(ks.map((k, i) => [k, bad[i]])), null, 'x', []]) {
      await set('r:p', value, raw);
      await expectTrue(store);
      expect(await kept()).toEqual(good);
    }
  });
  it.each(['read', 'kept'])('shows the totals even if its numbers cannot be %s', async (what) => {
    const { store, kept } = await setup(5), proto = IDBObjectStore.prototype, name = what === 'read' ? 'get' : 'put', real = proto[name] as (...a: any[]) => IDBRequest;
    const broken = vi.spyOn(proto, name).mockImplementation(function (this: IDBObjectStore, ...a: any[]) {
      const q = real.apply(this, a);
      if (a[what === 'read' ? 0 : 1] === 'r:p') this.transaction.abort(); // what a full disk does: the transaction is thrown away
      return q;
    });
    for (let i = 0; i < 2; i++) await expectTrue(store);
    expect(broken).toHaveBeenCalled(); broken.mockRestore();
    if (what === 'kept') expect(await kept()).toBeUndefined();
    await expectTrue(store); expect(Object.keys((await kept())!)).toHaveLength(5);
  });
  it('two tabs reading while a third saves end up with the right totals', async () => {
    const { name, store, ride } = await setup(20), others = [new SessionStore(name), new SessionStore(name)];
    for (let i = 0; i < 6; i++) {
      const reading = [store, others[0]].map((s) => s.summaries('p', WARMUP));
      for (let j = 0; j < i * 4; j++) await Promise.resolve();
      await others[1].save(ride(20 + i)); await Promise.all(reading);
      await expectTrue(store); await expectTrue(others[0]);
    }
  });
  it('keeps the id a ride was saved under, so a later rename still applies', async () => {
    const { store, ride, kept } = await setup(0);
    await store.save(ride(1, 'wattsurf'));
    for (let i = 0; i < 2; i++) expect((await expectTrue(store)).cadenza.rides).toBe(1);
    expect(Object.values((await kept())!)).toMatchObject([{ gameId: 'wattsurf' }]);
  });
});
