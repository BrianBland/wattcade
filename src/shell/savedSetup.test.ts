import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readSavedSetup, rememberDevices, SAVED_SETUP_KEY } from './savedSetup';

const mocks = vi.hoisted(() => {
  const instance = (id: string) => ({ id, name: 'same name', bluetoothDevice: { id, name: 'same name' } as BluetoothDevice, onSample: () => () => {}, onStatus: () => () => {}, disconnect: vi.fn(), capabilities: {} });
  return {
    trainer: vi.fn(async (d: BluetoothDevice) => instance(d.id)),
    hr: vi.fn(async (d: BluetoothDevice) => instance(d.id)),
    trainerPicker: vi.fn(async () => instance('new-trainer')),
    hrPicker: vi.fn(async () => instance('new-hr')),
    ride: vi.fn(async (_d: BluetoothDevice) => {}),
    ridePicker: vi.fn(),
    learned: new Map<string, string>(),
  };
});
vi.mock('../devices/ftms', () => ({ FtmsTrainer: { connectDevice: mocks.trainer, connect: mocks.trainerPicker } }));
vi.mock('../devices/hr', () => ({ HeartRateMonitor: { connectDevice: mocks.hr, connect: mocks.hrPicker } }));
vi.mock('../devices/zwiftRide', () => ({ RideControllerGroup: class {
  ids: string[] = [];
  get count() { return this.ids.length; }
  get sides() { return this.ids.map(id => ({ device: device(id), connected: true, side: mocks.learned.get(id) })); }
  get status() { return { connected: this.count > 0 }; }
  async addDevice(d: BluetoothDevice, opts: { signal: AbortSignal }) {
    await mocks.ride(d);
    if (!opts.signal.aborted) this.ids.push(d.id);
  }
  async addFromPicker() { mocks.ridePicker(); this.ids.push('new-side'); }
  onState() { return () => {}; } onStatus() { return () => {}; } onLog() { return () => {}; }
  async disconnect() {}
} }));
const device = (id: string, name = 'same name') => ({ id, name } as BluetoothDevice);
let values: Map<string, string>;
// services.ts imports the games registry, so its first import transforms every game. Warm that once so each
// test's fresh re-import (after vi.resetModules) only re-executes, and size timeouts for a loaded machine.
beforeAll(async () => { await import('./services'); }, 120_000);
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); mocks.learned.clear();
  values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('navigator', { bluetooth: { getDevices: vi.fn(async () => [device('trainer'), device('left'), device('right'), device('hr')]) } });
});
afterEach(() => vi.unstubAllGlobals());
function saveAll() {
  rememberDevices('trainer', ['trainer']); rememberDevices('controller', ['left', 'right']); rememberDevices('hr', ['hr']);
}

describe('saved setup', { timeout: 30_000 }, () => {
  it('validates stored IDs and survives corrupt or blocked storage', () => {
    values.set(SAVED_SETUP_KEY, '{'); expect(readSavedSetup()).toEqual({});
    values.set(SAVED_SETUP_KEY, JSON.stringify({ trainer: [null, '', 'trainer', 'extra'], controller: ['left', 'left', 'right'] }));
    expect(readSavedSetup()).toEqual({ trainer: ['trainer'], controller: ['left', 'right'] });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(readSavedSetup()).toEqual({}); expect(() => rememberDevices('hr', ['hr'])).not.toThrow();
  });
  it('restores all roles and both Ride sides once without opening a picker', async () => {
    saveAll(); const s = await import('./services');
    await Promise.all([s.restoreSavedSetup(), s.restoreSavedSetup()]);
    expect(navigator.bluetooth.getDevices).toHaveBeenCalledTimes(1);
    expect(mocks.trainer).toHaveBeenCalledWith(device('trainer'), expect.any(Function), expect.any(Function), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(mocks.hr).toHaveBeenCalledWith(device('hr'), expect.any(Function), expect.any(Function), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(mocks.ride.mock.calls.map(([d]) => d.id)).toEqual(['left', 'right']);
    expect(mocks.trainerPicker).not.toHaveBeenCalled(); expect(mocks.hrPicker).not.toHaveBeenCalled(); expect(mocks.ridePicker).not.toHaveBeenCalled();
    expect(s.controllerSetup().sides.length).toBe(2); expect(s.getDeviceStatus().trainer.connected).toBe(true);
  });
  it('discovers each saved device before GATT and never opens a picker', async () => {
    saveAll();
    const granted = ['hr', 'trainer', 'left', 'right'].map(id => {
      const d = new EventTarget() as BluetoothDevice;
      const signals: AbortSignal[] = [];
      const watchAdvertisements = vi.fn(async (opts: { signal: AbortSignal }) => { signals.push(opts.signal); });
      Object.assign(d, { id, name: id, watchAdvertisements });
      return { d, watchAdvertisements, signals };
    });
    vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => granted.map(g => g.d) } });
    const s = await import('./services'); const restoring = s.restoreSavedSetup();
    for (const [i, g] of granted.entries()) {
      await vi.waitFor(() => expect(g.watchAdvertisements).toHaveBeenCalledOnce());
      const kind = i === 0 ? 'hr' : i === 1 ? 'trainer' : 'controller';
      expect(s.getDeviceStatus()[kind].detail).toContain('Waiting for device advertisement');
      expect([mocks.hr, mocks.trainer, mocks.ride].reduce((sum, fn) => sum + fn.mock.calls.length, 0)).toBe(i);
      g.d.dispatchEvent(new Event('advertisementreceived'));
      await vi.waitFor(() => expect(g.signals[0].aborted).toBe(true));
    }
    await restoring;
    expect(s.getDeviceStatus().hr.connected).toBe(true); expect(s.controllerSetup().sides.length).toBe(2);
    expect(mocks.hrPicker).not.toHaveBeenCalled(); expect(mocks.trainerPicker).not.toHaveBeenCalled(); expect(mocks.ridePicker).not.toHaveBeenCalled();
  });
  it('tries another saved watch if discovery fails before GATT', async () => {
    rememberDevices('hr', ['mine', 'wife']);
    const mine = new EventTarget() as BluetoothDevice;
    Object.assign(mine, { id: 'mine', watchAdvertisements: () => Promise.reject(2) });
    vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [mine, device('wife')] } });
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(mocks.hr.mock.calls.map(([d]) => d.id)).toEqual(['wife']);
    expect(s.getDeviceStatus().hr.connected).toBe(true); expect(readSavedSetup().hr).toEqual(['wife', 'mine']);
    expect(mocks.hrPicker).not.toHaveBeenCalled();
  });
  it('preserves missing sides and keeps successful devices when another fails', async () => {
    saveAll(); vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [device('trainer'), device('left'), device('hr')] } });
    mocks.trainer.mockRejectedValueOnce(new Error('powered off'));
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(s.getDeviceStatus().trainer.error).toBe('powered off');
    expect(s.getDeviceStatus().hr.connected).toBe(true); expect(s.controllerSetup().sides.length).toBe(1);
    expect(s.getDeviceStatus().controller.error).toContain('restore Bluetooth permission');
    expect(readSavedSetup().controller).toEqual(['left', 'right']);
  });
  it.each(['unsupported', 'revoked', 'rejected'])('allows manual selection after %s permissions', async (mode) => {
    rememberDevices('trainer', ['trainer']);
    vi.stubGlobal('navigator', { bluetooth: mode === 'unsupported' ? {} : { getDevices: async () => { if (mode === 'rejected') throw new Error('denied'); return []; } } });
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(s.getDeviceStatus().trainer.busy).toBeFalsy(); expect(mocks.trainerPicker).not.toHaveBeenCalled();
    await s.connectDevice('trainer'); expect(mocks.trainerPicker).toHaveBeenCalledTimes(1);
    expect(readSavedSetup().trainer).toEqual(['new-trainer']);
  });
  it('tries the next watch if the last used watch is offline, without forgetting either', async () => {
    rememberDevices('hr', ['mine', 'wife']);
    vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [device('mine'), device('wife')] } });
    mocks.hr.mockRejectedValueOnce(new Error('offline'));
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(mocks.hr.mock.calls.map(([d]) => d.id)).toEqual(['mine', 'wife']);
    expect(s.getDeviceStatus().hr.connected).toBe(true);
    expect(readSavedSetup().hr).toEqual(['wife', 'mine']);
    expect(mocks.hrPicker).not.toHaveBeenCalled();
    expect(s.savedHrWatches().map(w => [w.id, w.selected])).toEqual([['wife', true], ['mine', false]]);
  });
  it('switches saved watches and adds another while preserving the pool', async () => {
    rememberDevices('hr', ['mine', 'wife']);
    vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [device('mine'), device('wife')] } });
    const s = await import('./services'); await s.restoreSavedSetup();
    await s.selectSavedHrWatch('wife');
    expect(mocks.hr.mock.calls.map(([d]) => d.id)).toEqual(['mine', 'wife']);
    expect(readSavedSetup().hr).toEqual(['wife', 'mine']);
    await s.selectSavedHrWatch('wife'); expect(mocks.hr).toHaveBeenCalledTimes(2);
    expect(mocks.hrPicker).not.toHaveBeenCalled();
    await s.connectDevice('hr');
    expect(readSavedSetup().hr).toEqual(['new-hr', 'wife', 'mine']);
    expect(s.savedHrWatches().find(w => w.id === 'new-hr')?.selected).toBe(true);
  });
  it('continues with the authorized watch when another grant is missing', async () => {
    rememberDevices('hr', ['mine', 'wife']);
    vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [device('wife')] } });
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(s.getDeviceStatus().hr.error).toBeUndefined();
    expect(readSavedSetup().hr).toEqual(['wife', 'mine']);
  });
  it('restores HR before a trainer that stalls, leaving watch selection usable', async () => {
    saveAll();
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const original = mocks.trainer.getMockImplementation()!;
    mocks.trainer.mockImplementationOnce(async d => { await blocked; return original(d); });
    const s = await import('./services'); const restoring = s.restoreSavedSetup();
    try {
      await vi.waitFor(() => expect(s.getDeviceStatus().hr.connected).toBe(true));
      expect(s.getDeviceStatus().hr.busy).toBeFalsy();
      expect(s.getDeviceStatus().trainer.busy).toBe(true);
    } finally { release(); await restoring; }
  });
  it('distinguishes an automatic failure from each manual saved-watch retry', async () => {
    rememberDevices('hr', ['hr']);
    mocks.hr.mockRejectedValueOnce(2).mockRejectedValueOnce(2).mockRejectedValueOnce(2);
    const s = await import('./services'); await s.restoreSavedSetup();
    expect(s.getDeviceStatus().hr.detail).toBe('Automatic watch connection #1 failed');
    expect(s.getDeviceStatus().hr.error).toContain('Select watch again');
    await s.selectSavedHrWatch('hr');
    expect(s.getDeviceStatus().hr.detail).toBe('Saved watch retry #2 failed');
    await s.selectSavedHrWatch('hr');
    expect(s.getDeviceStatus().hr.detail).toBe('Saved watch retry #3 failed');
    expect(mocks.hrPicker).not.toHaveBeenCalled();
    await s.connectDevice('hr');
    expect(mocks.hrPicker).toHaveBeenCalledTimes(1);
    expect(s.getDeviceStatus().hr.connected).toBe(true);
  });
  it('blocks manual picker requests while saved permissions are loading', async () => {
    rememberDevices('trainer', ['trainer']);
    let release!: (d: BluetoothDevice[]) => void;
    vi.stubGlobal('navigator', { bluetooth: { getDevices: () => new Promise<BluetoothDevice[]>(r => { release = r; }) } });
    const s = await import('./services'); const restore = s.restoreSavedSetup();
    await s.connectDevice('trainer'); expect(mocks.trainerPicker).not.toHaveBeenCalled();
    release([device('trainer')]); await restore;
  });
});
it('honors cancellation of roles still waiting for saved permissions', async () => {
  saveAll(); let release!: (d: BluetoothDevice[]) => void;
  vi.stubGlobal('navigator', { bluetooth: { getDevices: () => new Promise<BluetoothDevice[]>(r => { release = r; }) } });
  const s = await import('./services'); const restoring = s.restoreSavedSetup();
  await s.disconnectDevice('hr'); release([device('hr'), device('trainer'), device('left'), device('right')]); await restoring;
  expect(mocks.hr).not.toHaveBeenCalled(); expect(s.getDeviceStatus().hr).toEqual({ connected: false });
  expect(s.getDeviceStatus().trainer.connected).toBe(true);
});
it('does not attach a canceled factory result to the hub or overwrite the canceled status', async () => {
  rememberDevices('hr', ['hr']); let release!: () => void;
  const blocked = new Promise<void>(r => { release = r; }); const original = mocks.hr.getMockImplementation()!;
  mocks.hr.mockImplementationOnce(async d => { await blocked; return original(d); });
  const s = await import('./services'); const restoring = s.restoreSavedSetup();
  await vi.waitFor(() => expect(mocks.hr).toHaveBeenCalledOnce()); await s.disconnectDevice('hr');
  release(); await restoring; expect(s.getDeviceStatus().hr).toEqual({ connected: false });
  expect(s.savedHrWatches().every(w => !w.selected)).toBe(true);
});
it('preserves the active watch when the user cancels the replacement picker', async () => {
  rememberDevices('hr', ['hr']); const s = await import('./services'); await s.restoreSavedSetup();
  const active = await mocks.hr.mock.results[0].value;
  mocks.hrPicker.mockRejectedValueOnce(new DOMException('User canceled', 'NotFoundError'));
  await s.connectDevice('hr');
  expect(active.disconnect).not.toHaveBeenCalled(); expect(s.getDeviceStatus().hr.connected).toBe(true);
  expect(s.savedHrWatches().find(w => w.id === 'hr')?.selected).toBe(true);
});

it('uses saved side labels across reloads and retries just the failed peripheral', async () => {
  rememberDevices('controller', ['right', 'left']);
  mocks.learned.set('left', 'left'); mocks.learned.set('right', 'right');
  const initial = await import('./services'); await initial.restoreSavedSetup();
  expect(readSavedSetup().rideLabels).toEqual({ left: 'left', right: 'right' });
  // Reload with no input, the same two device names and a missing right controller.
  vi.resetModules(); vi.clearAllMocks(); mocks.learned.clear();
  rememberDevices('trainer', ['trainer']);
  mocks.ride.mockRejectedValueOnce(new Error('offline'));
  const s = await import('./services'); await s.restoreSavedSetup();
  expect(s.controllerSetup()).toEqual({ sides: [{ side: 'left' }], canRetry: true });
  expect(s.getDeviceStatus().controller).toMatchObject({ connected: true, busy: false });
  expect(s.getDeviceStatus().controller.error).toContain('Right controller');
  await s.retryControllers();
  expect(mocks.ride.mock.calls.map(([d]) => d.id)).toEqual(['right', 'left', 'right']);
  expect(mocks.ridePicker).not.toHaveBeenCalled();
  expect(s.controllerSetup()).toEqual({ sides: [{ side: 'left' }, { side: 'right' }], canRetry: false });
  expect(s.getDeviceStatus().controller.error).toBeUndefined();
});

it('publishes the first side while the second is still pending and keeps it on cancel', async () => {
  rememberDevices('controller', ['right', 'left']);
  let release!: () => void;
  mocks.ride.mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const s = await import('./services'); const restore = s.restoreSavedSetup();
  try {
    await vi.waitFor(() => expect(mocks.ride).toHaveBeenCalledTimes(2));
    expect(s.getDeviceStatus().controller).toMatchObject({ busy: true, connected: true });
    expect(s.dataHub.store.get().connected.controller).toBe(true);
    expect(s.controllerSetup().sides.length).toBe(1);
    await s.disconnectDevice('controller');
  } finally { release(); await restore; }
  expect(s.getDeviceStatus().controller).toMatchObject({ busy: false, connected: true });
  expect(s.controllerSetup().sides.length).toBe(1);
  await s.retryControllers(); expect(s.controllerSetup().sides.length).toBe(2);
  expect(mocks.ride.mock.calls.map(([d]) => d.id)).toEqual(['right', 'left', 'left']);
});

it('does not open a picker over another role and allows a fresh tap after setup', async () => {
  const s = await import('./services');
  const watch = s.connectDevice('hr');
  await s.connectDevice('controller');
  expect(mocks.ridePicker).not.toHaveBeenCalled();
  await watch; await s.connectDevice('controller');
  expect(mocks.ridePicker).toHaveBeenCalledOnce();
});

it('releases queued roles if the browser stalls while listing permissions', async () => {
  saveAll(); const s = await import('./services');
  vi.stubGlobal('navigator', { bluetooth: { getDevices: () => new Promise(() => {}) } });
  vi.useFakeTimers();
  try {
    const restore = s.restoreSavedSetup();
    expect(s.getDeviceStatus().controller.queued).toBe(true);
    await vi.advanceTimersByTimeAsync(8000); await restore;
    expect(s.getDeviceStatus().controller.error).toContain('finding saved devices');
    await s.connectDevice('trainer'); expect(mocks.trainerPicker).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it('restores calibration only for the same two controller IDs in either order', async () => {
  rememberDevices('controller', ['left', 'right']);
  const initial = await import('./services'); await initial.restoreSavedSetup();
  initial.setPaddleRange({ left: 10, right: 100 });
  initial.setPaddleRange({ left: 0, right: 0 });
  vi.resetModules();
  rememberDevices('controller', ['right', 'left']);
  const restored = await import('./services'); await restored.restoreSavedSetup();
  expect(restored.paddleRange()).toEqual({ left: 10, right: 100 });
  restored.input.setControllerState({ buttons: new Set(), paddleL: -10, paddleR: 100 });
  restored.input.beginTick(0.03);
  expect(restored.input.state()).toMatchObject({ paddleL: 1, paddleR: 1 });
  vi.resetModules();
  rememberDevices('controller', ['right', 'replacement']);
  vi.stubGlobal('navigator', { bluetooth: { getDevices: async () => [device('replacement'), device('right')] } });
  const replacement = await import('./services'); await replacement.restoreSavedSetup();
  expect(replacement.paddleRange()).toEqual({ left: 100, right: 100 });
});

it('keeps saved sides while two live controllers report the same side', async () => {
  rememberDevices('controller', ['right', 'left'], { right: 'right', left: 'left' });
  mocks.learned.set('left', 'right'); mocks.learned.set('right', 'right');
  const s = await import('./services'); await s.restoreSavedSetup();
  expect(readSavedSetup().rideLabels).toEqual({ left: 'left', right: 'right' });
});
