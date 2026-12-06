import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import type { InputState, SessionRecord } from '../../../contracts';
import { module } from '../index';
import { achievements } from '../achievements';
import { freshRockets, ROCKETS, selectedRocket, unlockedRockets } from '../rockets';
import { mountFor, ROAD_MOUNT } from '../render/rockets';
import { menuRocket } from '../render/renderer';
import { BIKES } from '../../../cosmetics/draw/bikes';
import { ITEMS } from '../../../cosmetics/catalog';
import type { FullSendSnapshot } from '../sim/sim';

describe('rockets', () => {
  it('each unlock is a real Full Send achievement, once; the starter is always there', () => {
    const ids = new Set(achievements.map((a) => a.id)), used = ROCKETS.map((r) => r.achievement).filter(Boolean);
    for (const a of used) expect(ids.has(a!), a!).toBe(true);
    expect(new Set(used).size).toBe(used.length);
    expect(unlockedRockets(testProfile()).map((r) => r.id)).toEqual(['red']);
  });
  it('a saved rocket you no longer own falls back to the starter; new unlocks are fresh until seen', () => {
    const p = testProfile({ achievements: ['fs_sky', 'fs_moon'] });
    expect(selectedRocket(p, 'retro')).toBe('retro');
    expect(selectedRocket(p, 'ion')).toBe('red');
    expect(selectedRocket(p, 'nonsense')).toBe('red');
    expect(freshRockets(p, ['twin'])).toEqual(['retro']);
  });
  it('the rack follows the bike: the road bike keeps the original mount', () => {
    expect(mountFor(BIKES.road)).toEqual({ axle: ROAD_MOUNT.axle, seat: [-3.6, -13.3] });
    const bmx = mountFor(BIKES.bmx);
    expect(bmx.seat[1]).toBeGreaterThan(ROAD_MOUNT.seat[1]); // lower saddle, lower rocket
    expect(bmx.axle[0]).toBe(-5.5);
    for (const def of Object.values(BIKES)) { const m = mountFor(def); expect(m.axle[1]).toBeLessThan(0); expect(Number.isFinite(m.seat[0])).toBe(true); }
  });
});

describe('the setup sign rocket row', () => {
  const idle: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  const session = (achs: string[], store: { data?: unknown }, input: { st: InputState }) => {
    const prof = testProfile({ achievements: achs });
    prof.gameData = store.data ? { fullsend: store.data } : {};
    return createGameSession({ game: module, profile: prof, input: { beginTick() {}, state: () => input.st }, fake: { script: 'hook-responsive' }, simOpts: {}, seed: 3, onSave: (d) => { store.data = d; } });
  };
  const press = (s: ReturnType<typeof session>, io: { st: InputState }, b: string) => { io.st = { ...idle, pressed: new Set([b]) } as InputState; s.step(1); io.st = idle; s.step(1); };
  const snap = (s: ReturnType<typeof session>) => s.sim.snapshot() as FullSendSnapshot;

  it('cycles only unlocked rockets, shows how to earn the next, saves the pick and clears NEW once you ride', () => {
    const store: { data?: unknown } = {}, io = { st: idle };
    const s = session(['fs_sky', 'fs_classic'], store, io);
    s.step(5);
    let m = snap(s).menu!;
    expect(m.rocket).toBe('red');
    expect(m.rockets!.filter((r) => !r.locked).map((r) => r.id)).toEqual(['red', 'twin', 'afterburner']);
    expect(m.rockets!.filter((r) => r.fresh).map((r) => r.id)).toEqual(['twin', 'afterburner']);
    const row = menuRocket(m)!;
    expect(row.fresh).toBe(true);
    expect(row.sub).toContain('3 of 7');
    expect(row.sub).toContain('Firework');
    press(s, io, 'down'); press(s, io, 'right'); press(s, io, 'right');
    expect(snap(s).menu!.rocket).toBe('afterburner');
    press(s, io, 'right');
    expect(snap(s).menu!.rocket).toBe('red'); // wraps round, skipping locked ones
    press(s, io, 'left');
    expect(snap(s).menu!.rocket).toBe('afterburner');
    s.sim.receive?.({ type: 'rocket', value: 'ion' }); s.step(1); // locked: a tap just steps to the next one you own
    expect(snap(s).menu!.rocket).toBe('red');
    s.sim.receive?.({ type: 'rocket', value: 'twin' }); s.step(1);
    expect(snap(s).menu!.rocket).toBe('twin');
    press(s, io, 'a');
    expect(s.sim.inMenu?.()).toBe(false);
    expect(snap(s).rocket).toBe('twin');
    expect((store.data as { rocket: string; rocketsSeen: string[] }).rocket).toBe('twin');
    const again = session(['fs_sky', 'fs_classic'], store, { st: idle });
    again.step(5);
    m = snap(again).menu!;
    expect(m.rocket).toBe('twin');
    expect(m.rockets!.some((r) => r.fresh)).toBe(false);
  });
  it('an older sim with no rocket list draws no rocket row', () => {
    expect(menuRocket({ row: 0, tour: 'quick', tours: [], reducedFlash: false, left: 1 })).toBeNull();
  });
});

describe('the bike rewards', () => {
  const rec = (summary: Record<string, number | string>, events: SessionRecord['events'] = []) =>
    ({ gameId: 'fullsend', durationS: 1200, gameSummary: summary, events } as unknown as SessionRecord);
  it('Moonwalker counts moon trips and Gold Standard counts golden tours; each gives a new bike', () => {
    const walker = achievements.find((a) => a.id === 'fs_moonwalker')!, gold = achievements.find((a) => a.id === 'fs_gold_standard')!;
    expect(walker.count!.of(rec({ moonVisits: 2 }), {} as never)).toBe(2);
    const done = [{ t: 1000, type: 'tourComplete', data: { tour: 'quick' } }] as SessionRecord['events'];
    expect(gold.count!.of(rec({ sets: 5, gold: 5 }, done), {} as never)).toBe(1);
    expect(gold.count!.of(rec({ sets: 5, gold: 4 }, done), {} as never)).toBe(0);
    expect(gold.count!.of(rec({ sets: 5, gold: 5 }), {} as never)).toBe(0);
    for (const [ach, bike] of [['fs_moonwalker', 'moonrover'], ['fs_gold_standard', 'streamliner']] as const) {
      const it = ITEMS.find((i) => 'achievement' in i.source && i.source.achievement === ach)!;
      expect(it.slot).toBe('bike'); expect(it.id).toBe(bike); expect(BIKES[bike]).toBeDefined();
    }
  });
});
