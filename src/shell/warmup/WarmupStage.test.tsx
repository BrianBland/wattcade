// @vitest-environment jsdom
// Devices that come and go during the warm-up: it stays one ride. The real stage, services and sim; only the devices, the storage and the pictures are made up.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { DeviceSample, Profile, SessionRecord, TrainerCommand } from '../../contracts';
import { testProfile } from '../../core/testProfile';

const mocks = vi.hoisted(() => ({ trainer: vi.fn(), hr: vi.fn(), frames: [] as FrameRequestCallback[] }));
vi.mock('idb-keyval', () => ({ createStore: () => ({}), get: async () => undefined, set: async () => {}, del: async () => {}, keys: async () => [], getMany: async () => [], update: async () => {} }));
vi.mock('../../devices/ftms', () => ({ FtmsTrainer: { connect: mocks.trainer } }));
vi.mock('../../devices/hr', () => ({ HeartRateMonitor: { connect: mocks.hr } }));
vi.mock('../drivein/DriveInScreen', () => ({ DriveInScreen: () => null }));

function device(id: string) {
  const samples = new Set<(s: DeviceSample) => void>(), statuses = new Set<(s: { connected: boolean }) => void>(), commands: TrainerCommand[] = [];
  let up = true;
  return {
    id, name: id, kind: 'ftms', capabilities: { sim: true, erg: true, resistance: true }, commands, stats: () => ({ packets: 1 }),
    onSample: (cb: (s: DeviceSample) => void) => { samples.add(cb); return () => { samples.delete(cb); }; }, onStatus: (cb: (s: { connected: boolean }) => void) => { statuses.add(cb); return () => { statuses.delete(cb); }; },
    apply: async (c: TrainerCommand) => { commands.push(c); return { ok: true }; }, disconnect: async () => {},
    says: (s: DeviceSample) => { if (up) for (const cb of samples) cb(s); }, link: (connected: boolean) => { up = connected; for (const cb of statuses) cb({ connected }); },
  };
}
type Device = ReturnType<typeof device>;

let S: typeof import('../services'), Stage: typeof import('./WarmupStage').WarmupStage, host: HTMLElement, now = 0;
let trainer: Device, strap: Device, saved: SessionRecord[] = [];
const lobby = () => S.lobbySession() as import('../../core').GameSession;
const connect = async (kind: 'trainer' | 'hr') => { mocks.trainer.mockResolvedValue(trainer); mocks.hr.mockResolvedValue(strap); await act(async () => { await S.connectDevice(kind); }); };
const link = (d: Device, on: boolean) => act(async () => d.link(on));
/** Draw for `s` seconds at 4 a second; the connected devices send 150 W at 80 rpm and 140 bpm each time. */
const ride = async (s: number, watts = 150) => {
  for (let i = 0; i < s * 4; i++) { now += 250; trainer.says({ power: watts, cadence: watts ? 80 : 0 }); strap.says({ hr: 140 }); await act(async () => { for (const f of mocks.frames.splice(0)) f(now); }); }
};
const show = (profile: Profile | null) => act(async () => render(<Stage profile={profile} profiles={[]} hud restartKey={0} driveInVisible={false} onSession={() => {}} onRideEnded={(r) => saved.push(r)} />, host));
const rider = testProfile({ id: 'p_1' });

beforeAll(async () => {
  S = await import('../services'); Stage = (await import('./WarmupStage')).WarmupStage; // every game comes along
  const { lobbyGame } = await import('../../games/registry');
  vi.spyOn(lobbyGame, 'loadRenderer').mockResolvedValue({ mount() {}, resize() {}, render() {}, unmount() {} });
}, 120_000);
beforeEach(() => {
  now = performance.now(); mocks.frames = []; saved = []; trainer = device('trainer'); strap = device('strap');
  vi.stubGlobal('navigator', { bluetooth: {}, getGamepads: () => [] });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => mocks.frames.push(f)); vi.stubGlobal('cancelAnimationFrame', () => { mocks.frames = []; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => { await act(async () => render(null, host)); host.remove(); S.setFake(false); await S.disconnectDevice('trainer'); await S.disconnectDevice('hr'); vi.unstubAllGlobals(); localStorage.clear(); });

it('stays one ride while the strap and the trainer drop and return', async () => {
  await connect('trainer'); await connect('hr'); await show(rider);
  const first = lobby();
  for (let i = 0; i < 4; i++) { await ride(35); await link(strap, false); await ride(5); await link(strap, true); }
  await link(trainer, false); await ride(5); expect(lobby().ctx.bike().raw.power).toBe(0);
  trainer.commands.length = 0; await link(trainer, true); await ride(35);
  expect(lobby()).toBe(first); expect(S.lobbyIsReal()).toBe(true); expect(S.lobbyActiveSeconds()).toBeGreaterThan(190);
  expect(trainer.commands.length).toBeGreaterThan(0); // it is told the road again
  await show(null); // back to the rider picker
  expect(saved).toHaveLength(1); expect(saved[0].durationS).toBeCloseTo(200, 0);
  expect(saved[0].stats.kj).toBeCloseTo(0.15 * 198, 0); // only 2 of the trainer's 5 s away count as nothing: a sample holds for 3 s
});

it('does not count waiting for the trainer: the ride starts when it joins, and a strap may join later', async () => {
  await connect('hr'); await show(rider); const waiting = lobby();
  await ride(60); expect(waiting.ctx.bike().raw).toMatchObject({ hr: 140, power: 0 });
  await connect('trainer'); const first = lobby(); expect(first).not.toBe(waiting);
  await S.disconnectDevice('hr'); await ride(60); await connect('hr'); await ride(70);
  expect(lobby()).toBe(first); expect(trainer.commands.length).toBeGreaterThan(0);
  await show(null);
  expect(saved).toHaveLength(1); expect(saved[0].durationS).toBeCloseTo(130, 0);
  expect(saved[0].stats).toMatchObject({ avgPower: 150, maxPower: 150, avgHr: 140 }); expect(saved[0].stats.kj).toBeCloseTo(0.15 * 130, 0);
});

it('starts over between the demo bike and real devices, and keeps nothing of the demo bike', async () => {
  await show(rider); await ride(150); const demo = lobby();
  expect(demo.fakeBike).toBeDefined(); expect(demo.ctx.bike().crankRevs).toBeGreaterThan(1);
  await connect('hr'); const real = lobby();
  expect(real).not.toBe(demo); expect(real.fakeBike).toBeUndefined(); expect(saved).toEqual([]);
  await connect('trainer'); await ride(130);
  await act(async () => S.setFake(true)); // "Try a demo ride" on the Connect screen
  expect(lobby().fakeBike).toBeDefined(); expect(saved).toHaveLength(1); expect(saved[0].stats.maxPower).toBe(150);
  await ride(150); await act(async () => S.setFake(false));
  expect(lobby().fakeBike).toBeUndefined(); expect(S.lobbyActiveSeconds()).toBe(0); expect(saved).toHaveLength(1);
});

it('saves the ride on its own when the trainer never returns, and starts over for the next rider', async () => {
  await connect('trainer'); await connect('hr'); await show(rider); await ride(130); const first = lobby();
  await link(trainer, false); await ride(60);
  expect(lobby()).toBe(first); expect(JSON.parse(localStorage.getItem('wattcade.pendingRide')!)).toMatchObject({ profileId: 'p_1' }); // safe if the page is closed now
  await ride(130); expect(lobby()).not.toBe(first); expect(saved).toHaveLength(1); expect(saved[0].stats.kj).toBeCloseTo(0.15 * 133, 0);
  const second = lobby(); await show(testProfile({ id: 'p_2' })); expect(lobby()).not.toBe(second); expect(saved).toHaveLength(1);
});
