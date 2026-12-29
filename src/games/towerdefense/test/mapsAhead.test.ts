import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameSession, TimelineInput } from '../../../core';
import { testProfile } from '../../../core/testProfile';
import { module } from '../index';
import { specKey } from '../sim/baked';
import { CAMPAIGN, quickRide } from '../sim/campaign';
import { planLevel, runAttempt } from '../sim/generator';
import type { TdSnapshot } from '../sim/types';
import type { LevelWorkerRequest } from '../render/levelWorker';
import { mapsAfter } from '../render/levelPool';

const QUICK = 1, ENDLESS = 2;
/** On the ride select, with the first `cleared` campaign levels done. */
function menu(seed: number, cleared: number) {
  const campaign = Object.fromEntries(CAMPAIGN.slice(0, cleared).map((c) => [c.id, 3]));
  const s = createGameSession({ game: module, profile: testProfile({ gameData: { towerdefense: { v: 4, runs: 3, quickSeed: seed, endlessSeed: seed, campaign } } }),
    input: new TimelineInput([]), fake: { script: 'z2' }, seed: 1 });
  s.tuning.set('towerdefense.commitGuardS', 0); s.step(1);
  return { s, snap: () => s.sim.snapshot() as TdSnapshot, send: (a: unknown) => { s.sim.receive!(a); s.step(1); } };
}
const keys = (maps: readonly Parameters<typeof specKey>[0][]) => maps.map(specKey);

describe('the map after the next one', () => {
  it.each([0, 12, 30])('is the one the sim brings up after a start, a run and "New map" (%i levels cleared)', (cleared) => {
    const { snap, send } = menu(301, cleared);
    const first = snap(), [quick, endless] = keys(mapsAfter(first.nextMaps, first.garage!.open));
    send({ type: 'quickReroll' });
    expect(keys(snap().nextMaps)).toEqual([quick, specKey(first.nextMaps[1])]);
    send({ type: 'garageRow', row: ENDLESS }); send({ type: 'bail' });
    expect(keys(snap().nextMaps)).toEqual([quick, endless]);
    const [after] = keys(mapsAfter(snap().nextMaps, snap().garage!.open));
    send({ type: 'garageRow', row: QUICK }); send({ type: 'bail' });
    expect(keys(snap().nextMaps)).toEqual([after, endless]);
  }, 30_000);

  it('stays the same map when the ride length changes', () => {
    const { snap, send } = menu(321, 12), before = keys(mapsAfter(snap().nextMaps, snap().garage!.open)), minutes = snap().garage!.rows[QUICK].name;
    send({ type: 'garageStep', row: QUICK, step: 1 });
    expect(snap().garage!.rows[QUICK].name).not.toBe(minutes);
    expect(keys(mapsAfter(snap().nextMaps, snap().garage!.open))).toEqual(before);
  });
});

describe('the workers, with nothing else left to make', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  async function page(broken = false, cores = 4) {
    const asked: number[] = [];
    vi.stubGlobal('location', { origin: 'http://localhost' });
    vi.stubGlobal('navigator', { hardwareConcurrency: cores });
    vi.stubGlobal('URL', class extends URL { constructor(p: string) { super(p, 'http://localhost'); } });
    vi.stubGlobal('Worker', class {
      onmessage: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; gone = false;
      constructor() { if (broken) setTimeout(() => this.onerror?.({ message: 'no such file' })); }
      terminate() { this.gone = true; }
      postMessage({ id, spec, attempt }: LevelWorkerRequest) {
        asked.push(spec.seed);
        const o = { style: spec.roadStyle, ground: spec.ground, pads: spec.pads };
        if (!broken) setTimeout(() => { if (!this.gone) this.onmessage?.({ data: { id, outcome: runAttempt(planLevel(spec.seed, o), attempt, o) } }); });
      }
    });
    vi.resetModules();
    return { asked, pool: await import('../render/levelPool'), known: (await import('../sim/levelCache')).knownLevel };
  }

  it('make the later maps one after the other, each only once the maps before it are there', async () => {
    const { asked, pool, known } = await page(), next = [quickRide(341, 20), quickRide(351, 20)], later = pool.mapsAfter(next, 0), spare = [...later];
    for (const m of next) void pool.prefetchLevel(m);
    await vi.waitFor(() => { pool.prefetchSpare(spare); expect(later.every(known)).toBe(true); }, { timeout: 20_000, interval: 1 }); // every frame
    expect(next.every(known)).toBe(true); expect(spare).toEqual([]);
    const order = asked.map((seed) => ([341, 351].includes(seed) ? 0 : seed === 342 ? 1 : 2));
    expect(order).toEqual([...order].sort()); expect(new Set(order).size).toBe(3);
  }, 30_000);

  it('are not asked again and again when they fail', async () => {
    const { asked, pool } = await page(true), spare = pool.mapsAfter([quickRide(361, 20), quickRide(371, 20)], 0), quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    pool.prefetchSpare(spare); const first = asked.length; expect(first).toBeGreaterThan(0);
    await vi.waitFor(() => expect(quiet).toHaveBeenCalled());
    for (let i = 0; i < 5; i++) pool.prefetchSpare(spare);
    expect(spare).toEqual([]); expect(asked).toHaveLength(first);
    quiet.mockRestore();
  });

  it('leave them out with only one or two cores', async () => {
    for (const cores of [1, 2, 3]) {
      const { asked, pool } = await page(false, cores); pool.prefetchSpare(pool.mapsAfter([quickRide(380 + cores, 20)], 0));
      expect(asked.length > 0).toBe(cores === 3);
    }
  });
});
