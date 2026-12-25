import { beforeAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { rememberDevices } from './savedSetup';

// Every device takes no time to connect once it is heard, so the times below are the looks alone.
const mocks = vi.hoisted(() => ({ calls: [] as string[], fails: new Set<string>() }));
const instance = (id: string) => ({ id, name: id, bluetoothDevice: { id, name: id }, capabilities: {}, onSample: () => () => {}, onStatus: () => () => {}, disconnect: async () => {} });
const connect = async (d: BluetoothDevice) => { mocks.calls.push(`${Date.now() / 1000} connect ${d.id}`); if (mocks.fails.has(d.id)) throw new Error('no pulse'); return instance(d.id); };
vi.mock('../devices/ftms', () => ({ FtmsTrainer: { connectDevice: connect } }));
vi.mock('../devices/hr', () => ({ HeartRateMonitor: { connectDevice: connect } }));
vi.mock('../devices/zwiftRide', () => ({ RideControllerGroup: class {
  ids: string[] = [];
  get count() { return this.ids.length; }
  get sides() { return this.ids.map((id) => ({ device: { id }, connected: true, side: id })); }
  get status() { return { connected: this.count > 0 }; }
  async addDevice(d: BluetoothDevice) { await connect(d); this.ids.push(d.id); }
  onState() { return () => {}; } onStatus() { return () => {}; } onLog() { return () => {}; }
} }));

/** A saved device; `heardAt`: the second from which it can be heard (Infinity: off). */
function device(id: string, heardAt = 0): BluetoothDevice {
  const d = new EventTarget() as BluetoothDevice;
  const watchAdvertisements = async ({ signal }: { signal: AbortSignal }) => {
    mocks.calls.push(`${Date.now() / 1000} look ${id}`);
    const t = setInterval(() => { if (signal.aborted) clearInterval(t); else if (Date.now() >= heardAt * 1000) d.dispatchEvent(new Event('advertisementreceived')); }, 500);
  };
  return Object.assign(d, { id, name: id, watchAdvertisements });
}

beforeAll(async () => { await import('./services'); }, 120_000); // transforms every game once, as in savedSetup.test.ts
beforeEach(() => {
  vi.resetModules(); mocks.calls.length = 0; mocks.fails.clear();
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Open the app with these devices saved, and let `seconds` pass. */
async function start(watches: BluetoothDevice[], others = [device('trainer'), device('left'), device('right')]) {
  vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [...watches, ...others] } });
  rememberDevices('trainer', others.filter((d) => d.id === 'trainer').map((d) => d.id)); rememberDevices('controller', others.filter((d) => d.id !== 'trainer').map((d) => d.id));
  for (const w of [...watches].reverse()) rememberDevices('hr', [w.id]);
  const s = await import('./services');
  vi.useFakeTimers({ now: 0 });
  void s.restoreSavedSetup();
  const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
  return { s, seconds, st: () => s.getDeviceStatus() };
}

it('sets up the watch, the trainer and both sides in that order when everything is on, with one look each', async () => {
  const { seconds } = await start([device('watch')]);
  await seconds(60);
  expect(mocks.calls).toEqual(['0 look watch', '0.5 connect watch', '0.5 look trainer', '1 connect trainer', '1 look left', '1.5 connect left', '1.5 look right', '2 connect right']);
});

it('looks 3 s for a watch that is off, goes on to the trainer, and comes back to the watch at the end', async () => {
  const { st, seconds } = await start([device('watch', 8)]);
  await seconds(3.6);
  expect(st().trainer.connected).toBe(true); expect(st().hr).toMatchObject({ connected: false, busy: true, queued: true });
  await seconds(5);
  expect(mocks.calls).toEqual(['0 look watch', '3 look trainer', '3.5 connect trainer', '3.5 look left', '4 connect left', '4 look right', '4.5 connect right', '4.5 look watch', '8 connect watch']);
  expect(st().hr.connected).toBe(true);
});

it('gives a watch that stays off one full look at the end, then frees the setup', async () => {
  const { st, seconds } = await start([device('watch', Infinity)]);
  await seconds(14.4); expect(st().hr.busy).toBe(true); // the others are done at 4.5 s
  await seconds(0.2); expect(st().hr).toMatchObject({ connected: false, error: expect.stringContaining('Select watch again') });
  expect(Object.values(st()).some((d) => d.busy)).toBe(false);
});

it('takes the next saved watch at once, and does not look for the first one again', async () => {
  const { st, seconds } = await start([device('mine', Infinity), device('hers')]);
  await seconds(60);
  expect(mocks.calls.slice(0, 4)).toEqual(['0 look mine', '3 look hers', '3.5 connect hers', '3.5 look trainer']);
  expect(mocks.calls.filter((c) => c.endsWith('look mine'))).toHaveLength(1); expect(st().hr.connected).toBe(true);
});

it('does not come back to a watch the rider skipped, or to one that was heard but gave no pulse', async () => {
  const skipped = await start([device('watch', Infinity)]);
  await skipped.seconds(3.2); await skipped.s.disconnectDevice('hr'); await skipped.seconds(60);
  expect(mocks.calls.filter((c) => c.endsWith('look watch'))).toHaveLength(1); expect(skipped.st().hr).toEqual({ connected: false });

  vi.useRealTimers(); vi.resetModules(); mocks.calls.length = 0; mocks.fails.add('watch');
  const silent = await start([device('watch')]);
  await silent.seconds(60);
  expect(mocks.calls.filter((c) => c.endsWith('watch'))).toEqual(['0 look watch', '0.5 connect watch']); expect(silent.st().hr.busy).toBeFalsy();
});

it('looks the full 10 s at once when only a watch is saved', async () => {
  const { st, seconds } = await start([device('watch', 9)], []);
  await seconds(9.1);
  expect(mocks.calls).toEqual(['0 look watch', '9 connect watch']); expect(st().hr.connected).toBe(true);
});
