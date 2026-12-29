// @vitest-environment jsdom
// The trainer connects after a game has started on the demo bike: the game starts over on it. The real app and services; only the devices, the storage and the menus around the game are made up.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { useEffect } from 'preact/hooks';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { DeviceSample, GameModule, Profile, SessionRecord, TrainerCommand } from '../contracts';
import { testProfile } from '../core/testProfile';

const mocks = vi.hoisted(() => ({ store: new Map<string, unknown>(), picked: vi.fn(), game: null as unknown, frames: [] as FrameRequestCallback[] }));
vi.mock('idb-keyval', () => {
  const { store } = mocks;
  return { createStore: () => ({}), get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v), del: async (k: string) => void store.delete(k),
    keys: async () => [...store.keys()], getMany: async (ks: string[]) => ks.map((k) => store.get(k)), update: async (k: string, f: (v: unknown) => unknown) => void store.set(k, f(store.get(k))) };
});
vi.mock('../devices/ftms', () => ({ FtmsTrainer: { connect: mocks.picked } }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: ({ entrance, onEntered }: { entrance: unknown; onEntered: () => void }) => { useEffect(() => { if (entrance) onEntered(); }, [entrance]); return null; } }));
vi.mock('./game/prewarm', async (real) => ({ ...await real<object>(), prewarmGame: async () => null, takeWarmGame: () => null }));
vi.mock('./screens/Connect', () => ({ Connect: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>next</button> }));
vi.mock('./screens/ProfilePicker', () => ({ ProfilePicker: ({ profiles, onPick }: { profiles: Profile[]; onPick: (p: Profile) => void }) => <button onClick={() => onPick(profiles[0])}>next</button> }));
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay }: { onPlay: (g: GameModule) => void }) => <button onClick={() => onPlay(mocks.game as GameModule)}>next</button> }));
vi.mock('./screens/Summary', () => ({ Summary: () => null }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));
vi.mock('./hud/HudLayer', () => ({ HudLayer: () => null }));

function fakeTrainer(erg = true) {
  const samples = new Set<(s: DeviceSample) => void>(), statuses = new Set<(s: { connected: boolean }) => void>(), commands: TrainerCommand[] = [];
  let packets = 0;
  return {
    id: 'trainer', name: 'trainer', kind: 'ftms', capabilities: { sim: true, erg, resistance: true }, commands, stats: () => ({ packets }),
    onSample: (cb: (s: DeviceSample) => void) => { samples.add(cb); return () => { samples.delete(cb); }; }, onStatus: (cb: (s: { connected: boolean }) => void) => { statuses.add(cb); return () => { statuses.delete(cb); }; },
    apply: async (c: TrainerCommand) => { commands.push(c); return { ok: true }; }, disconnect: async () => {},
    says: (power: number) => { packets++; for (const cb of samples) cb({ power, cadence: 80 }); }, link: (connected: boolean) => { for (const cb of statuses) cb({ connected }); },
  };
}
/** A 6 % hill that counts the revs ridden on it into its save. `over` ends it. */
const hill = (over: { is: boolean }, extra: Partial<GameModule> = {}): GameModule => ({
  id: 'hill', title: 'Hill', blurb: '', tags: [], ...extra,
  createSim: (ctx) => { const save = { revs: 0, ...ctx.load<{ revs: number }>() }, from = ctx.bike().crankRevs; let revs = 0; ctx.resistance.set({ id: 'hill', mode: 'sim', gradePct: 6 });
    return { update() { revs = ctx.bike().crankRevs - from; }, snapshot: () => ({}), isOver: () => over.is, summary: () => ({ revs }), dispose: () => ctx.save({ revs: save.revs + revs }) }; },
  loadRenderer: async () => ({ mount() {}, resize() {}, render() {}, unmount() {} }),
});
let S: typeof import('./services'), host: HTMLElement, now = 0;
const ride = () => S.activeSession() as import('../core').GameSession;
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const click = async (label: RegExp) => { await act(async () => { [...host.querySelectorAll('button')].find((b) => label.test(b.textContent ?? ''))!.click(); }); await settle(); };
const key = async (code: string) => { await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); window.dispatchEvent(new KeyboardEvent('keyup', { code })); }); };
/** Let the app draw for `s` seconds at 4 a second, the trainer sending `watts` each time (null: silent). */
const seconds = async (s: number, trainer?: ReturnType<typeof fakeTrainer>, watts: number | null = null) => {
  for (let i = 0; i < s * 4; i++) { now += 250; if (watts !== null) trainer!.says(watts); const due = mocks.frames.splice(0); if (due.length) await act(async () => { for (const f of due) f(now); }); if (!mocks.frames.length) await settle(); }
};
const link = async (trainer: ReturnType<typeof fakeTrainer>) => { mocks.picked.mockResolvedValue(trainer); await S.connectDevice('trainer'); await settle(); };
const saved = () => (mocks.store.get('p_1') as Profile).gameData.hill;
const grades = (t: ReturnType<typeof fakeTrainer>) => t.commands.map((c) => (c.mode === 'sim' ? c.gradePct : NaN));

beforeAll(async () => { S = await import('./services'); }, 120_000); // every game comes along
beforeEach(async () => {
  now = performance.now(); mocks.store.clear(); mocks.frames = [];
  mocks.store.set('p_1', { ...testProfile({ id: 'p_1' }), gameData: { hill: { revs: 1000 } } });
  vi.stubGlobal('navigator', { bluetooth: {}, getGamepads: () => [] });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => mocks.frames.push(f)); vi.stubGlobal('cancelAnimationFrame', () => { mocks.frames = []; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(async () => { await act(async () => render(null, host)); host.remove(); S.abandonSession(); S.setFake(false); await S.disconnectDevice('trainer'); vi.unstubAllGlobals(); });

/** From the first screen into the game with nothing connected, `s` seconds into the ride. */
async function demoRide(s: number, game: GameModule = hill({ is: false }), chosen = false) {
  if (chosen) S.setFake(true);
  mocks.game = game; host = document.body.appendChild(document.createElement('div'));
  const { App } = await import('./App');
  await act(async () => render(<App />, host)); await settle();
  await click(/next/); await click(/next/); await click(/next/); await click(/start/i);
  await seconds(s);
  expect(ride().fakeBike).toBeDefined(); expect(ride().ctx.bike().crankRevs).toBeGreaterThan(1);
}

it('starts the game over at the trainer\'s first data: eased in from flat, and nothing the demo bike rode is kept', async () => {
  const trainer = fakeTrainer(); await demoRide(150); const demo = ride();
  await link(trainer); await seconds(1);
  expect(ride()).toBe(demo); expect(trainer.commands).toEqual([]); // connected, but silent
  await seconds(140, trainer, 90);
  expect(ride()).not.toBe(demo); expect(ride().fakeBike).toBeUndefined();
  const g = grades(trainer); expect(g[0]).toBe(0); expect(g.at(-1)).toBe(6);
  for (let i = 1; i < g.length; i++) expect(g[i] - g[i - 1]).toBeLessThanOrEqual(1.1);
  expect(saved()).toEqual({ revs: 1000 }); // as before the demo bike's 150 s

  const { record, award, profile } = await S.finishSession(mocks.store.get('p_1') as Profile);
  expect(record.samples.length).toBeGreaterThan(130); expect(new Set(record.samples.map((s) => s.power))).toEqual(new Set([90]));
  expect(record.durationS).toBeLessThan(141); expect(record.stats.kj).toBeCloseTo(0.09 * record.durationS, 0); expect(record.gameSummary.revs).toBeCloseTo(record.durationS * 80 / 60, -1);
  expect(award.xpGained).toBeGreaterThan(0); expect(profile.power?.bests['60']?.allTime.w).toBe(90);
  expect([...mocks.store.keys()].filter((k) => k.startsWith('s:'))).toHaveLength(1);
});

it('starts over once: a trainer that drops and returns goes on with the same ride', async () => {
  const trainer = fakeTrainer(); await demoRide(5); await link(trainer); await seconds(10, trainer, 200);
  const real = ride(), t = real.clock.now(); expect(real.fakeBike).toBeUndefined();
  trainer.link(false); await seconds(6); expect(ride().ctx.bike().raw.power).toBe(0);
  trainer.link(true); await seconds(5, trainer, 210);
  expect(ride()).toBe(real); expect(real.clock.now()).toBeGreaterThan(t + 10); expect(real.ctx.bike().raw.power).toBe(210);
});

it('waits while the ride is paused or stopped, and sends the trainer nothing until then', async () => {
  const trainer = fakeTrainer(); await demoRide(5); const demo = ride();
  await key('Digit0'); await link(trainer); await seconds(3, trainer, 200); // panic stop
  expect(ride()).toBe(demo); expect(trainer.commands).toEqual([]);
  await key('Escape'); await seconds(3, trainer, 200); // the pause menu
  expect(ride()).toBe(demo); expect(trainer.commands).toEqual([]);
  await key('Escape'); await seconds(1, trainer, 200);
  expect(ride()).not.toBe(demo); expect(ride().fakeBike).toBeUndefined(); expect(grades(trainer)[0]).toBe(0);
});

it('leaves a finished ride alone: it is saved as the demo ride it was', async () => {
  const over = { is: false }, trainer = fakeTrainer(); await demoRide(5, hill(over));
  over.is = true; await seconds(0.25); await link(trainer); await seconds(5, trainer, 200);
  expect(trainer.commands).toEqual([]); expect(S.activeSession()).toBeNull();
  const rides = [...mocks.store].filter(([k]) => k.startsWith('s:')).map(([, r]) => r as SessionRecord);
  expect(rides).toHaveLength(1); expect(rides[0].stats.maxPower).toBeLessThan(200);
});

it.each([['a demo bike the rider chose', true, fakeTrainer()], ['a game the trainer cannot run', false, fakeTrainer(false)]])('leaves %s alone', async (_, chosen, trainer) => {
  await demoRide(5, hill({ is: false }, chosen ? {} : { requires: { erg: true } }), chosen); const demo = ride();
  await link(trainer); await seconds(5, trainer, 200);
  expect(ride()).toBe(demo); expect(demo.ctx.bike().connected.fake).toBe(true); expect(trainer.commands).toEqual([]);
});
