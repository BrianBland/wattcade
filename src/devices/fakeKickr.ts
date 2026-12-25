import { vi } from 'vitest';
import { CHAR, FTMS_SERVICE } from './ftms/codec';
import { RIDE_UUIDS, ZWIFT_SERVICES } from './zwiftRide/codec';

/** A KICKR CORE for tests: its FTMS control point accepts every command; `shift` adds Zwift's shifting service. */
export function fakeKickr(shift = true) {
  const device = new EventTarget() as BluetoothDevice;
  const cp = new EventTarget(), bike = new EventTarget(), response = new EventTarget(), data = new EventTarget();
  for (const c of [cp, bike, response, data]) Object.assign(c, { startNotifications: async () => c });
  const order: string[] = [];
  const ftmsWrite = vi.fn(async (bytes: Uint8Array) => {
    order.push(`ftms:${bytes[0]}`);
    Object.assign(cp, { value: new DataView(Uint8Array.of(0x80, bytes[0], 1).buffer) });
    cp.dispatchEvent(new Event('characteristicvaluechanged'));
  });
  Object.assign(cp, { uuid: 'ftms-control', properties: { write: true }, writeValueWithResponse: ftmsWrite });
  const nativeWrite = vi.fn(async (_bytes: Uint8Array) => { order.push('native'); });
  const writer = { uuid: RIDE_UUIDS.syncRx, properties: { write: true }, writeValueWithResponse: nativeWrite };
  const service = (chars: Array<[BluetoothCharacteristicUUID, unknown]>) => ({ getCharacteristic: async (uuid: BluetoothCharacteristicUUID) => {
    const c = chars.find(([id]) => id === uuid);
    if (!c) throw new Error('absent characteristic');
    return c[1];
  } });
  const ftms = service([[CHAR.controlPoint, cp], [CHAR.indoorBikeData, bike]]);
  const native = service([[RIDE_UUIDS.syncRx, writer], [RIDE_UUIDS.syncTx, response], [RIDE_UUIDS.async, data]]);
  const server = { getPrimaryService: async (uuid: BluetoothServiceUUID) => {
    if (uuid === FTMS_SERVICE) return ftms;
    if (shift && ZWIFT_SERVICES.includes(uuid as typeof ZWIFT_SERVICES[number])) return native;
    throw new Error('service unavailable / permission not granted');
  } };
  const gatt = { connected: false, connect: vi.fn(async () => { gatt.connected = true; return server; }),
    disconnect: vi.fn(() => { gatt.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); }) };
  Object.assign(device, { id: 'native-core', name: 'KICKR CORE', gatt });
  return { device, nativeWrite, ftmsWrite, order, connect: gatt.connect, disconnect: gatt.disconnect, response };
}
