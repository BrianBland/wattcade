import { beforeAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';
import { rememberDevices } from './savedSetup';

// Every device takes no time to connect once it is heard, so the times below are the looks alone.
const mocks = vi.hoisted(() => ({ calls: [] as string[], fails: new Set<string>(), pick: null as null | { id: string } }));
const instance = (id: string) => ({ id, name: id, bluetoothDevice: { id, name: id }, capabilities: {}, stats: () => ({ packets: 1 }), onSample: () => () => {}, onStatus: () => () => {}, apply: async () => ({ ok: true }), disconnect: async () => {} });
const connect = async (d: { id: string }) => { mocks.calls.push(`connect ${d.id}`); if (mocks.fails.has(d.id)) throw new Error('setup failed'); return instance(d.id); };
const pick = async (_p: unknown, _l: unknown, o: { beforeConnect?: () => Promise<void> }) => {
  if (!mocks.pick) throw Object.assign(new Error('closed'), { name: 'NotFoundError' });
  await o.beforeConnect?.(); return connect(mocks.pick);
};
vi.mock('../devices/ftms', () => ({ FtmsTrainer: { connectDevice: connect, connect: pick } }));
vi.mock('../devices/hr', () => ({ HeartRateMonitor: { connectDevice: connect, connect: pick } }));
vi.mock('../devices/zwiftRide', () => ({ RideControllerGroup: class {
  ids: string[] = [];
  get count() { return this.ids.length; }
  get sides() { return this.ids.map((id) => ({ device: { id }, connected: true, side: id })); }
  get status() { return { connected: this.count > 0 }; }
  async addDevice(d: BluetoothDevice) { await connect(d); this.ids.push(d.id); }
  onState() { return () => {}; } onStatus() { return () => {}; } onLog() { return () => {}; }
} }));

/** A saved device that is heard from second `onAt` of the page's life; every look at it is written down. */
function device(id: string, onAt = 0): BluetoothDevice {
  const d = new EventTarget() as BluetoothDevice;
  const watchAdvertisements = async ({ signal }: { signal: AbortSignal }) => {
    mocks.calls.push(`look ${id}`);
    const t = setInterval(() => { if (signal.aborted) clearInterval(t); else if (Date.now() >= onAt * 1000) d.dispatchEvent(new Event('advertisementreceived')); }, 500);
  };
  return Object.assign(d, { id, name: id, watchAdvertisements, gatt: { disconnect: vi.fn() } });
}
const game = { id: 'g', title: 'G', createSim: () => ({ update() {}, snapshot: () => ({}), summary: () => ({}), hud: () => ({}), isOver: () => false }) } as unknown as GameModule;
const rider = { id: 'p', gameData: {}, settings: {} } as unknown as Profile;

beforeAll(async () => { await import('./services'); }, 120_000); // transforms every game once, as in savedSetup.test.ts
beforeEach(() => {
  vi.resetModules(); mocks.calls.length = 0; mocks.fails.clear(); mocks.pick = null;
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Open the app with these devices saved. Its own looks are over well before the first minute. */
async function open(devices: { trainer?: BluetoothDevice; hr?: BluetoothDevice; sides?: BluetoothDevice[] }) {
  const { trainer, hr, sides = [] } = devices;
  vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [trainer, hr, ...sides].filter(Boolean) } });
  if (trainer) rememberDevices('trainer', [trainer.id]);
  if (hr) rememberDevices('hr', [hr.id]);
  if (sides.length) rememberDevices('controller', sides.map((d) => d.id));
  const s = await import('./services');
  vi.useFakeTimers({ now: 0 });
  void s.restoreSavedSetup();
  const until = (t: number) => vi.advanceTimersByTimeAsync(t * 1000 - Date.now());
  const since = async (t: number) => { mocks.calls.length = 0; await until(t); return mocks.calls.filter((c) => c.startsWith('look')).length; };
  return { s, until, since, on: () => s.getDeviceStatus(), tap: () => { document.dispatchEvent(new Event('pointerdown')); } };
}

it('connects whatever is switched on after the app has opened, without a tap', async () => {
  const { s, until, on } = await open({ trainer: device('trainer', 90), hr: device('watch', 120), sides: [device('left', 150), device('right')] });
  await until(89);
  expect([on().trainer.connected, on().hr.connected, s.controllerSetup().sides.length]).toEqual([false, false, 1]);
  expect(Object.values(on()).some((d) => d.busy)).toBe(false); // the looks don't hold the rider's buttons
  await until(200);
  expect([on().trainer.connected, on().hr.connected, s.controllerSetup().sides.length]).toEqual([true, true, 2]);
  const looks = mocks.calls.length; await until(500);
  expect(mocks.calls).toHaveLength(looks); // everything is there: no more looks
});

it('stops ten minutes after the last press and goes on at the next one', async () => {
  const { since, until, on, tap } = await open({ trainer: device('trainer', 1300) });
  expect(await since(600)).toBeGreaterThan(10);
  await until(620); expect(await since(1400)).toBe(0); expect(on().trainer.connected).toBe(false);
  tap(); await until(1405); expect(on().trainer.connected).toBe(true);
});

it('looks for a trainer in a demo ride only until the ride is long enough to be saved', async () => {
  const { s, since, on } = await open({ trainer: device('trainer', 300) });
  await since(30);
  const ride = s.startSession(game, rider, () => {}) as unknown as { step(n: number): void };
  expect(await since(120)).toBeGreaterThan(1);
  ride.step(60 * 125);
  await since(121); expect(await since(400)).toBe(0);
  s.abandonSession(); await since(420); expect(on().trainer.connected).toBe(true);
});

it('looks for a strap in the menus, never in a game on the trainer', async () => {
  const { s, since, on, tap } = await open({ trainer: device('trainer'), hr: device('watch', 300) });
  await since(30); expect(on().trainer.connected).toBe(true); expect(await since(100)).toBeGreaterThan(1);
  s.startSession(game, rider, () => {}); await since(101);
  expect(await since(400)).toBe(0);
  s.abandonSession(); tap(); await since(420); expect(on().hr.connected).toBe(true);
});

it('does not try to connect a strap beside a trainer in use when the browser cannot listen for it', async () => {
  const deaf = (id: string, onAt: number) => {
    const connect = vi.fn(async () => { if (Date.now() < onAt * 1000) throw new Error('not there'); });
    return { d: Object.assign(device(id), { watchAdvertisements: undefined, gatt: { connect, disconnect: vi.fn() } }) as unknown as BluetoothDevice, connect };
  };
  const trainer = deaf('trainer', 60), strap = deaf('watch', 5000);
  mocks.fails.add('trainer').add('watch'); // both off while the app opens
  const { until, on } = await open({ trainer: trainer.d, hr: strap.d });
  await until(50); mocks.fails.delete('trainer');
  expect(strap.connect.mock.calls.length).toBeGreaterThan(0);
  await until(100); expect(on().trainer.connected).toBe(true);
  strap.connect.mockClear(); await until(400); expect(strap.connect).not.toHaveBeenCalled();
});

it('goes on after a picker that was closed, and not once the rider has picked another trainer', async () => {
  const { s, since } = await open({ trainer: device('old', 5000) });
  await since(30); await s.connectDevice('trainer'); expect(await since(100)).toBeGreaterThan(1);
  mocks.pick = { id: 'new' }; mocks.fails.add('new'); await s.connectDevice('trainer'); expect(await since(300)).toBe(0);
});

it('gives up on a trainer that answers but fails three set-ups', async () => {
  mocks.fails.add('trainer');
  const { since, until } = await open({ trainer: device('trainer', 60) });
  await since(500); expect(mocks.calls.filter((c) => c === 'connect trainer')).toHaveLength(3);
  await until(520); expect(await since(600)).toBe(0);
});

it('leaves a connection alone that the rider made meanwhile', async () => {
  const { awaitSavedDevice } = await import('./savedDiscovery');
  vi.useFakeTimers({ now: 0 });
  const d = device('left', Infinity), stop = new AbortController();
  const found = awaitSavedDevice(d, () => true, stop.signal); found.catch(() => {});
  await vi.advanceTimersByTimeAsync(5000); stop.abort();
  await expect(found).rejects.toThrow('canceled'); expect(d.gatt!.disconnect).not.toHaveBeenCalled();
});
