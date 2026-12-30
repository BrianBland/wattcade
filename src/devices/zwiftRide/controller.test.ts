import { afterEach, expect, it, vi } from 'vitest';
import { ZwiftRideController } from './controller';
import { RideControllerGroup } from './group';
import { RIDE_UUIDS } from './codec';

afterEach(() => vi.useRealTimers());
function ride(id: string) {
  const device = new EventTarget() as BluetoothDevice;
  const asyncCh = new EventTarget() as BluetoothRemoteGATTCharacteristic;
  Object.assign(asyncCh, { uuid: RIDE_UUIDS.async, properties: { notify: true }, startNotifications: vi.fn(async () => asyncCh) });
  const rx = { uuid: RIDE_UUIDS.syncRx, properties: { writeWithoutResponse: true }, writeValueWithoutResponse: vi.fn(async () => {}) };
  const svc = { getCharacteristics: vi.fn(async () => [asyncCh, rx]) };
  const server = { getPrimaryService: vi.fn(async (uuid: BluetoothServiceUUID) => { if (typeof uuid === 'number') throw new Error('optional service unavailable'); return svc; }) };
  Object.assign(device, { id, gatt: { connect: vi.fn(async () => server), disconnect: vi.fn(() => device.dispatchEvent(new Event('gattserverdisconnected'))) } });
  return { device, asyncCh, rx };
}
it('clears controller state on disconnect, recovers once, and stops when canceled', async () => {
  vi.useFakeTimers(); const r = ride('ride-recovery'); const controller = await ZwiftRideController.connectDevice(r.device);
  const states = vi.fn(); controller.onState(states); const group = new RideControllerGroup(); group.add(controller);
  expect(group.count).toBe(1);
  r.device.dispatchEvent(new Event('gattserverdisconnected')); r.device.dispatchEvent(new Event('gattserverdisconnected'));
  expect(group.count).toBe(0); expect(states).toHaveBeenLastCalledWith({ buttons: new Set(), paddleL: 0, paddleR: 0 });
  await vi.advanceTimersByTimeAsync(2000);
  expect(r.device.gatt!.connect).toHaveBeenCalledTimes(2); expect(group.count).toBe(1);
  expect(r.rx.writeValueWithoutResponse).toHaveBeenCalledTimes(2);
  await group.disconnect(); await vi.advanceTimersByTimeAsync(60000);
  expect(r.device.gatt!.connect).toHaveBeenCalledTimes(2);
});
it('closes a failed initial controller connection without orphan retries', async () => {
  vi.useFakeTimers(); const r = ride('ride-failure'); vi.mocked(r.device.gatt!.connect).mockRejectedValue(2);
  const failed = expect(ZwiftRideController.connectDevice(r.device)).rejects.toBe(2);
  await vi.advanceTimersByTimeAsync(10000); await failed;
  r.device.dispatchEvent(new Event('gattserverdisconnected')); await vi.advanceTimersByTimeAsync(60000);
  expect(r.device.gatt!.connect).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(0);
});
it('replaces a failed offline side while retaining the working controller', async () => {
  vi.useFakeTimers(); const left = ride('replace-left'); const right = ride('keep-right');
  const original = vi.mocked(left.device.gatt!.connect).getMockImplementation()!;
  const group = new RideControllerGroup(); await group.addDevice(left.device); await group.addDevice(right.device);
  vi.mocked(left.device.gatt!.connect).mockRejectedValue(2);
  left.device.dispatchEvent(new Event('gattserverdisconnected')); await vi.advanceTimersByTimeAsync(40000);
  expect(group.count).toBe(1); expect(group.ids).toEqual(['replace-left', 'keep-right']);
  vi.mocked(left.device.gatt!.connect).mockImplementation(original); await group.addDevice(left.device);
  expect(group.count).toBe(2); expect(group.ids).toEqual(['keep-right', 'replace-left']);
  expect(right.device.gatt!.connect).toHaveBeenCalledOnce(); expect(right.device.gatt!.disconnect).not.toHaveBeenCalled();
  await group.disconnect();
});

function notify(ch: BluetoothRemoteGATTCharacteristic, ...bytes: number[]) {
  Object.assign(ch, { value: new DataView(new Uint8Array(bytes).buffer) });
  ch.dispatchEvent(new Event('characteristicvaluechanged'));
}

it('keeps setup metadata and learns each side before merging same-name devices', async () => {
  const a = ride('a'), b = ride('b');
  for (const r of [a, b]) Object.assign(r.device, { name: 'Zwift SF2' });
  a.rx.writeValueWithoutResponse.mockImplementationOnce(async () => {
    notify(a.asyncCh, 0x19, 0x10, 75);
    notify(a.asyncCh, 0x23, 0x08, 0xef, 0xff, 3); // A
  });
  const group = new RideControllerGroup();
  await group.addDevice(a.device); await group.addDevice(b.device);
  expect(group.sides.map(s => s.side)).toEqual(['right', undefined]);
  expect(group.status.battery).toBe(75);
  const changed = vi.fn(); group.onStatus(changed);
  notify(b.asyncCh, 0x23, 0x08, 0xff, 0xff, 3); // released
  expect(changed).not.toHaveBeenCalled();
  notify(b.asyncCh, 0x23, 0x08, 0xff, 0xfd, 3); // left shifter
  expect(changed).toHaveBeenCalledOnce();
  expect(group.sides.map(s => s.side)).toEqual(['right', 'left']);
  a.device.dispatchEvent(new Event('gattserverdisconnected'));
  expect(group.sides.map(s => [s.side, s.connected])).toEqual([['right', false], ['left', true]]);
  await group.removeOffline('a');
  expect(group.count).toBe(1);
  expect(b.device.gatt!.disconnect).not.toHaveBeenCalled();
  await group.disconnect();
});

it('ignores a picker that resolves after cancellation and keeps the connected side', async () => {
  const a = ride('a'), b = ride('b');
  const group = new RideControllerGroup(); await group.addDevice(a.device);
  const scope = new AbortController();
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => b.device } });
  try {
    const adding = group.addFromPicker({ signal: scope.signal });
    scope.abort();
    await expect(adding).rejects.toThrow('canceled');
    expect(b.device.gatt!.connect).not.toHaveBeenCalled();
    expect(group.ids).toEqual(['a']);
  } finally { vi.unstubAllGlobals(); await group.disconnect(); }
});

it('corrects a right wake label from the D-pad even with a small left pull', async () => {
  const left = ride('left'), right = ride('right');
  const group = new RideControllerGroup();
  await group.addDevice(right.device); await group.addDevice(left.device);
  const states = vi.fn(); group.onState(states);
  notify(right.asyncCh, 0x23, 8, 0xef, 0xff, 3); // A
  notify(left.asyncCh, 0x23, 8, 0xff, 0xdf, 3); // early right hood bit
  expect(group.sides.map(s => s.side)).toEqual(['right', 'right']);
  const changed = vi.fn(); group.onStatus(changed);
  notify(left.asyncCh, 0x23, 8, 0xfe, 0xff, 3); // D-pad left
  notify(left.asyncCh, 0x23, 8, 0xff, 0xff, 3, 0x12, 6, 0x0a, 4, 8, 0, 0x10, 19); // -10
  notify(right.asyncCh, 0x23, 8, 0xff, 0xff, 3, 0x1a, 5, 8, 1, 0x10, 200, 1); // +100
  expect(group.sides.map(s => s.side)).toEqual(['right', 'left']);
  expect(changed).toHaveBeenCalledOnce();
  expect(states).toHaveBeenLastCalledWith({ buttons: new Set(), paddleL: -10, paddleR: 100 });
  await group.disconnect();
});

it('retains the signed peak and its wire packet after release, separately from the latest input', async () => {
  const left = ride('low-range');
  const group = new RideControllerGroup();
  await group.addDevice(left.device);
  notify(left.asyncCh, 0x23, 8, 0xff, 0xdf, 3); // initial right hood bit
  notify(left.asyncCh, 0x23, 8, 0xff, 0xff, 3, 0x12, 6, 0x0a, 4, 8, 0, 0x10, 41);
  notify(left.asyncCh, 0x23, 8, 0xff, 0xff, 3);
  expect(group.sides[0].side).toBe('left');
  expect(group.stats().lastStatusHex).toEqual(['23 08 ff ff 03']);
  expect(group.diagnostics()[0]).toContain('peak L -21 [23 08 ff ff 03 12 06 0a 04 08 00 10 29]');
  await group.disconnect();
});

it('recovers both silent GATT drops without disconnecting idle controllers', async () => {
  vi.useFakeTimers();
  const pair = [ride('l'), ride('r')];
  const group = new RideControllerGroup();
  for (const r of pair) {
    const gatt = r.device.gatt!;
    const connect = vi.mocked(gatt.connect).getMockImplementation()!;
    vi.mocked(gatt.connect).mockImplementation(async () => {
      Object.assign(gatt, { connected: true });
      return connect();
    });
    await group.addDevice(r.device);
  }
  await vi.advanceTimersByTimeAsync(30000);
  for (const r of pair) {
    expect(r.device.gatt!.connect).toHaveBeenCalledOnce();
    Object.assign(r.device.gatt!, { connected: false });
  }
  await vi.advanceTimersByTimeAsync(2000);
  expect(group.count).toBe(0);
  await vi.advanceTimersByTimeAsync(2000);
  expect(group.count).toBe(2);
  const states = vi.fn(); group.onState(states);
  for (const r of pair) {
    expect(r.rx.writeValueWithoutResponse).toHaveBeenCalledTimes(2);
    notify(r.asyncCh, 0x23, 8, 0xfe, 0xff, 3);
  }
  expect(states).toHaveBeenCalledTimes(2);
  await group.disconnect();
  expect(vi.getTimerCount()).toBe(0);
});
