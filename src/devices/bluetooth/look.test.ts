import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FtmsTrainer } from '../ftms/trainer';
import { fakeKickr } from '../fakeKickr';
import { ConnectionLifecycle, pickDevice, serializeBluetooth } from './lifecycle';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const FAILED = 'Reconnect failed — tap to retry';
const run = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);

/** A linked KICKR that leaves; connect() to it hangs until disconnect() (as on iOS) or fails at once. */
async function lostTrainer(absent: 'hangs' | 'fails' = 'hangs') {
  const f = fakeKickr(), link = f.connect.getMockImplementation()!;
  const trainer = await FtmsTrainer.connectDevice(f.device);
  const status = vi.fn(); trainer.onStatus(status);
  let cancel = () => {};
  f.connect.mockImplementation(() => absent === 'fails' ? Promise.reject(new Error('not in reach'))
    : new Promise((_, reject) => { cancel = () => reject(new Error('aborted')); }));
  const drop = f.disconnect.getMockImplementation()!;
  f.disconnect.mockImplementation(() => { cancel(); drop(); });
  f.device.dispatchEvent(new Event('gattserverdisconnected'));
  for (let s = 0; s < 120 && status.mock.lastCall?.[0].detail !== FAILED; s++) await run(1);
  expect(f.connect).toHaveBeenCalledTimes(5); // the first link and the four quick tries
  expect(status).toHaveBeenLastCalledWith({ connected: false, detail: FAILED });
  return { ...f, trainer, status, back: () => f.connect.mockImplementation(link) };
}

it('finds a trainer that comes back after hours, takes control again and sends only what is asked now', async () => {
  const t = await lostTrainer();
  await t.trainer.apply({ mode: 'sim', gradePct: 9, virtualGear: 20 }); // asked while it is away: never sent
  await run(3 * 3600); t.ftmsWrite.mockClear(); t.nativeWrite.mockClear(); t.back(); await run(76);
  expect(t.status).toHaveBeenLastCalledWith({ connected: true, detail: 'Native shifting · 24 gears' });
  expect(t.ftmsWrite.mock.calls.map(([b]) => b[0])).toEqual([0x00, 0x07]); // request control, start
  await t.trainer.apply({ mode: 'sim', gradePct: 2, virtualGear: 14 });
  expect([...t.ftmsWrite.mock.calls.at(-1)![0]].slice(3, 5)).toEqual([200, 0]);
  await t.trainer.disconnect();
});
it('says nothing while it looks, so the retry button stays, and slows down to one try a minute', async () => {
  const t = await lostTrainer('fails'); t.status.mockClear();
  const tries = async (s: number) => { const n = t.connect.mock.calls.length; await run(s); return t.connect.mock.calls.length - n; };
  expect(await tries(60)).toBeGreaterThanOrEqual(3);
  await run(3600); expect(await tries(3600)).toBeLessThanOrEqual(60);
  expect(t.status).not.toHaveBeenCalled();
  await t.trainer.disconnect(); expect(await tries(3600)).toBe(0); expect(vi.getTimerCount()).toBe(0);
});
it('stops at once for another device or the picker, and does not start while they are busy', async () => {
  const t = await lostTrainer(); await run(16); const n = t.connect.mock.calls.length;
  expect(n).toBe(6); // one look, hanging
  const other = vi.fn(async () => {}); void serializeBluetooth(other); await run(0.6); expect(other).toHaveBeenCalled();
  let close!: (d: BluetoothDevice) => void;
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: () => new Promise(r => { close = r; }) } });
  await run(16); expect(t.connect).toHaveBeenCalledTimes(n + 1);
  const picked = pickDevice({ acceptAllDevices: true }); await run(300);
  expect(t.disconnect).toHaveBeenCalledTimes(6); // the hanging look was cancelled
  expect(t.connect).toHaveBeenCalledTimes(n + 1);
  close(t.device); await picked; await run(17); expect(t.connect).toHaveBeenCalledTimes(n + 2);
  await t.trainer.disconnect();
});
it('stays quiet about a device that comes and goes, and starts over once it has stayed for a minute', async () => {
  const t = await lostTrainer('fails'); t.back(); await run(16); expect(t.status).toHaveBeenLastCalledWith(expect.objectContaining({ connected: true }));
  const drop = () => { t.device.dispatchEvent(new Event('gattserverdisconnected')); };
  const n = t.connect.mock.calls.length;
  for (let s = 0; s < 3600; s += 5) if (t.status.mock.lastCall![0].connected) { await run(5); drop(); expect(t.status).toHaveBeenLastCalledWith({ connected: false, detail: FAILED }); } else await run(5);
  expect(t.connect.mock.calls.length - n).toBeLessThan(100);
  await run(70); expect(t.status).toHaveBeenLastCalledWith(expect.objectContaining({ connected: true })); await run(61);
  drop(); expect(t.status).toHaveBeenLastCalledWith({ connected: false, detail: 'Waiting 2s before reconnecting' });
  await run(2.1); expect(t.status).toHaveBeenLastCalledWith(expect.objectContaining({ connected: true }));
  await t.trainer.disconnect();
});
it('never tries while the page is hidden', async () => {
  const t = await lostTrainer('fails'); vi.stubGlobal('document', { visibilityState: 'hidden' });
  const n = t.connect.mock.calls.length; await run(600); expect(t.connect).toHaveBeenCalledTimes(n);
  vi.stubGlobal('document', { visibilityState: 'visible' }); t.back(); await run(2);
  expect(t.status).toHaveBeenLastCalledWith(expect.objectContaining({ connected: true }));
  await t.trainer.disconnect();
});
it('never puts a second connect on top of one that never settles, and lets the next lost device have its turn', async () => {
  const lost = async (id: string, connect: () => Promise<never>) => {
    const life = new ConnectionLifecycle({ id, name: id, gatt: { disconnect() {} } } as unknown as BluetoothDevice, () => {});
    await life.connect(async () => {}); const native = vi.fn(connect);
    life.recover(async a => { await a.step('connecting GATT', native, 15000); }, () => {});
    return { life, native };
  };
  const deaf = await lost('deaf', () => new Promise(() => {})), other = await lost('other', () => Promise.reject(new Error('no')));
  await run(3600); expect(deaf.native).toHaveBeenCalledTimes(1); expect(other.native.mock.calls.length).toBeGreaterThan(40);
  await deaf.life.close(); await other.life.close(); await run(3); expect(vi.getTimerCount()).toBe(0);
});
