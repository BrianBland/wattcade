import { beforeAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { get } from 'idb-keyval';
import type { DeviceSample, GameModule, SessionRecord, TrainerCommand } from '../contracts';
import { testProfile } from '../core/testProfile';

// A device that links and speaks when the test says so.
const mocks = vi.hoisted(() => ({ store: new Map<string, unknown>(), trainer: vi.fn(), hr: vi.fn(), trainerPicker: vi.fn(), hrPicker: vi.fn() }));
vi.mock('idb-keyval', () => {
  const { store } = mocks;
  return { createStore: () => ({}), get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v), del: async (k: string) => void store.delete(k),
    keys: async () => [...store.keys()], getMany: async (ks: string[]) => ks.map((k) => store.get(k)), update: async (k: string, f: (v: unknown) => unknown) => void store.set(k, f(store.get(k))) };
});
vi.mock('../devices/ftms', () => ({ FtmsTrainer: { connectDevice: mocks.trainer, connect: mocks.trainerPicker } }));
vi.mock('../devices/hr', () => ({ HeartRateMonitor: { connectDevice: mocks.hr, connect: mocks.hrPicker } }));

function fakeDevice(id: string, capabilities = { sim: true, erg: true, resistance: true }) {
  const samples = new Set<(s: DeviceSample) => void>(), statuses = new Set<(s: { connected: boolean; detail?: string }) => void>(), commands: TrainerCommand[] = [];
  return {
    id, name: id, kind: 'ftms', bluetoothDevice: { id, name: id }, capabilities, commands,
    onSample: (cb: (s: DeviceSample) => void) => { samples.add(cb); return () => { samples.delete(cb); }; },
    onStatus: (cb: (s: { connected: boolean; detail?: string }) => void) => { statuses.add(cb); return () => { statuses.delete(cb); }; },
    apply: (c: TrainerCommand) => { commands.push(c); return Promise.resolve({ ok: true }); }, disconnect: vi.fn(async () => {}),
    says: (s: DeviceSample) => { for (const cb of samples) cb(s); }, link: (connected: boolean) => { for (const cb of statuses) cb({ connected }); },
  };
}
const game = (id = 'toy', over: Partial<GameModule> = {}): GameModule => ({
  id, title: 'Toy', blurb: '', tags: [],
  createSim: (ctx) => { ctx.resistance.set({ id: 'hill', mode: 'sim', gradePct: 6 }); return { update() {}, snapshot: () => ({}), isOver: () => false, summary: () => ({}) }; },
  loadRenderer: () => Promise.reject(new Error('n/a')), ...over,
});
type Ride = import('../core').GameSession;

// services.ts imports every game: warm that once, as savedSetup.test.ts does.
beforeAll(async () => { await import('./services'); }, 120_000);
beforeEach(() => {
  vi.resetModules(); mocks.store.clear();
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('navigator', { bluetooth: {} });
});
afterEach(() => vi.unstubAllGlobals());

/** Nothing is connected, so the ride starts on the demo bike; the trainer links 20 s in. */
async function demoRide(o: { chosen?: boolean; game?: GameModule; trainer?: ReturnType<typeof fakeDevice> } = {}) {
  const S = await import('./services'), trainer = o.trainer ?? fakeDevice('trainer'), profile = testProfile({ id: 'p_1' });
  mocks.store.set(profile.id, profile);
  if (o.chosen) S.setFake(true);
  const ride = S.startSession(o.game ?? game(), profile, () => {}) as Ride;
  const bike = () => ride.ctx.bike();
  /** Ride on, with the trainer sending `watts` once a tick (null: silent). */
  const seconds = (s: number, watts: number | null = null) => { for (let i = 0; i < s * 30; i++) { if (watts !== null) trainer.says({ power: watts, cadence: 80 }); ride.step(1); } };
  seconds(20);
  mocks.trainerPicker.mockResolvedValue(trainer);
  await S.connectDevice('trainer');
  return { S, trainer, profile, ride, bike, seconds };
}

it('a ride begun on the demo bike goes on with the real trainer from its first data, totals and averages carried on', async () => {
  const { S, trainer, ride, bike, seconds } = await demoRide();
  seconds(1); // linked, but silent: the demo bike rides on
  expect(ride.fakeBike).toBeDefined(); expect(trainer.commands).toEqual([]);
  const before = structuredClone(bike());
  expect(before.crankRevs).toBeGreaterThan(5); expect(before.raw.power).toBeGreaterThan(50);

  trainer.says({ power: 321, cadence: 80 }); ride.step(1);
  expect(bike().raw).toMatchObject({ power: 321, cadence: 80 });
  expect(bike().connected).toMatchObject({ trainer: true, fake: false, hr: false });
  expect(bike().crankRevs - before.crankRevs).toBeCloseTo(80 / 60 / 30, 5);
  expect(bike().kj - before.kj).toBeCloseTo(321 / 1000 / 30, 5);
  expect(Math.abs(bike().power3s - before.power3s)).toBeLessThan(5);

  // The hill eases in from flat, as after a game's start, and ends on the game's own 6 %.
  expect(trainer.commands).toHaveLength(1); expect(trainer.commands[0]).toMatchObject({ mode: 'sim', gradePct: expect.closeTo(0, 1) });
  seconds(8, 200);
  const grades = trainer.commands.map((c) => (c.mode === 'sim' ? c.gradePct : NaN));
  expect(grades.at(-1)).toBe(6); for (let i = 1; i < grades.length; i++) expect(grades[i] - grades[i - 1]).toBeLessThanOrEqual(1);
  expect(S.debugSnapshot().fake).toBe(false);
  expect(bike().raw.hr).toBeNull(); // the demo bike's heart rate is gone too
});

it('stays on the real trainer when it drops, comes back or is chosen again, and takes a strap that links later', async () => {
  const { S, trainer, bike, seconds } = await demoRide();
  seconds(8, 200);
  trainer.link(false); seconds(5);
  expect(bike().raw.power).toBe(0); expect(bike().connected).toMatchObject({ trainer: false, fake: false });
  trainer.commands.length = 0; trainer.link(true); seconds(2, 210);
  expect(bike().raw.power).toBe(210); expect(trainer.commands[0]).toEqual({ mode: 'sim', gradePct: 6 });

  const strap = fakeDevice('strap'); mocks.hrPicker.mockResolvedValue(strap); await S.connectDevice('hr');
  strap.says({ hr: 141 }); seconds(1, 210);
  expect(bike().raw.hr).toBe(141); expect(bike().connected.hr).toBe(true);

  const other = fakeDevice('other'); mocks.trainerPicker.mockResolvedValue(other); await S.connectDevice('trainer');
  other.says({ power: 150, cadence: 70 }); trainer.says({ power: 999, cadence: 1 }); seconds(1);
  expect(bike().raw.power).toBe(150); expect(other.commands.length).toBeGreaterThan(0);
});

it('takes over in the pause menu, and eases in from flat once the ride goes on', async () => {
  const { ride, trainer, bike, seconds } = await demoRide();
  ride.pause(); trainer.says({ power: 0, cadence: 0 }); ride.frame(1);
  expect(trainer.commands).toEqual([]); expect(ride.fakeBike).toBeUndefined();
  ride.resume(); seconds(1, 180);
  expect(trainer.commands[0]).toMatchObject({ mode: 'sim', gradePct: expect.closeTo(0, 1) }); expect(bike().raw.power).toBe(180);
});

it('leaves a demo bike the rider chose, and a game this trainer cannot run, alone', async () => {
  const chosen = await demoRide({ chosen: true });
  chosen.seconds(3, 321); expect(chosen.ride.fakeBike).toBeDefined(); expect(chosen.bike().raw.power).not.toBe(321); expect(chosen.trainer.commands).toEqual([]);

  vi.resetModules();
  const noErg = fakeDevice('trainer', { sim: true, erg: false, resistance: true }), needsErg = game('watershed', { requires: { erg: true } });
  const erg = await demoRide({ game: needsErg, trainer: noErg });
  erg.seconds(3, 321); expect(erg.ride.fakeBike).toBeDefined(); expect(noErg.commands).toEqual([]);
});

it('saves the whole ride, but takes power bests only from the part ridden on the trainer', async () => {
  const { S, profile, seconds } = await demoRide();
  seconds(150, 90); // easier than the demo bike
  const { record, award, profile: after } = await S.finishSession(profile);
  expect(record.durationS).toBeCloseTo(170, 0); expect(record.samples).toHaveLength(170);
  expect(Math.max(...record.samples.slice(0, 20).map((s) => s.power))).toBeGreaterThan(100);
  expect((await get<SessionRecord>([...mocks.store.keys()].find((k) => k.startsWith('s:'))!))?.samples).toHaveLength(170);
  expect(award.xpGained).toBeGreaterThan(0);
  expect(after.power?.bests['5']?.allTime.w).toBe(90); expect(after.power?.bests['60']?.allTime.w).toBe(90);
});
