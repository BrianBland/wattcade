// A device that drops again while it is being set up, on a radio that does one thing at a time.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FtmsTrainer } from '../ftms/trainer';
import { CHAR, FTMS_SERVICE } from '../ftms/codec';
import { HeartRateMonitor } from '../hr/monitor';
import { ZwiftRideController } from '../zwiftRide/controller';
import { RIDE_UUIDS, ZWIFT_SERVICES } from '../zwiftRide/codec';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const run = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);
let made = 0;

/** What the radio is doing now, and every call that came while it was still busy (refused, as a phone may do). */
function newRadio() { return { busy: '', clashes: [] as string[] }; }
/** `lateMs`: a call that is open when the device drops goes on for so long and then succeeds; without it the drop ends it. */
function peripheral(radio: ReturnType<typeof newRadio>, name: string, services: Record<string, Record<string, (ch: Ch, bytes?: Uint8Array) => void>>, lateMs = 0) {
  const listeners = new Set<unknown>(), track = <T extends EventTarget>(t: T) => {
    const add = t.addEventListener.bind(t), remove = t.removeEventListener.bind(t);
    t.addEventListener = (type: string, fn: never) => { listeners.add(fn); add(type, fn); };
    t.removeEventListener = (type: string, fn: never) => { listeners.delete(fn); remove(type, fn); };
    return t;
  };
  const p = { listeners, listening: new Set<string>(), connected: false, away: false, open: '', calls: [] as string[], drop, leave() { p.away = true; drop(); } };
  let end: ((ok: boolean, after?: number) => void) | undefined;
  const lost = () => new DOMException('GATT Server is disconnected', 'NetworkError');
  function call<T>(what: string, ms: number, value: () => T): Promise<T> {
    p.calls.push(what);
    if (radio.busy) { radio.clashes.push(`${name} ${what} during ${radio.busy}`); return Promise.reject(new Error('GATT operation already in progress')); }
    if (what !== 'connect' && !p.connected) return Promise.reject(lost());
    radio.busy = `${name} ${what}`; p.open = what;
    return new Promise((resolve, reject) => {
      const finish = (ok: boolean) => { end = undefined; radio.busy = ''; p.open = ''; try { if (!ok) throw lost(); resolve(value()); } catch (e) { reject(e); } };
      const done = () => { if (what === 'connect' && p.away) timer = setTimeout(done, 100); else finish(true); };
      let timer = setTimeout(done, ms);
      end = (ok, after = 0) => { clearTimeout(timer); end = undefined; if (after) setTimeout(() => finish(ok), after); else finish(ok); };
    });
  }
  function drop() {
    p.connected = false; p.listening.clear();
    end?.(!!lateMs, lateMs);
    device.dispatchEvent(new Event('gattserverdisconnected'));
  }
  const chars = (all: Record<string, (ch: Ch, bytes?: Uint8Array) => void>) => Object.entries(all).map(([uuid, act]) => {
    const ch = track(new EventTarget()) as Ch;
    const write = (b: Uint8Array) => call('write', 30, () => act(ch, b));
    return Object.assign(ch, { uuid, properties: { notify: true, write: true }, writeValueWithResponse: write, writeValueWithoutResponse: write,
      startNotifications: () => call('startNotifications', 100, () => { if (p.connected) p.listening.add(uuid); act(ch); return ch; }) });
  });
  const missing = () => { throw new DOMException('not there', 'NotFoundError'); };
  const server = { getPrimaryService: (id: string) => call('getPrimaryService', 60, () => {
    const all = services[id] ? chars(services[id]) : missing();
    return { uuid: id, getCharacteristics: () => call('getCharacteristics', 60, () => all),
      getCharacteristic: (c: unknown) => call('getCharacteristic', 60, () => all.find((x) => x.uuid === String(c)) ?? missing()) };
  }) };
  const device = Object.assign(track(new EventTarget()), { id: `${name} ${++made}`, name, gatt: {
    connect: () => call('connect', 300, () => { p.connected = true; return server; }),
    disconnect() { const was = p.connected; p.connected = false; p.listening.clear(); if (p.open === 'connect' && !lateMs) end?.(false); if (was) drop(); },
  } }) as unknown as BluetoothDevice;
  return Object.assign(p, { device });
}
type Ch = EventTarget & { uuid: string; value?: DataView };
const say = (ch: Ch, ...bytes: number[]) => { ch.value = new DataView(Uint8Array.from(bytes).buffer); ch.dispatchEvent(new Event('characteristicvaluechanged')); };
type Radio = ReturnType<typeof newRadio>;
const newStrap = (r: Radio, lateMs = 0) => {
  const worn = { on: true };
  const p = peripheral(r, 'strap', { '0000180d-0000-1000-8000-00805f9b34fb': { '00002a37-0000-1000-8000-00805f9b34fb': (ch) => {
    const beat = () => { if (!p.listening.size) return; if (worn.on) say(ch, 0, 75); setTimeout(beat, 1000); }; setTimeout(beat, 800);
  } } }, lateMs);
  return Object.assign(p, { worn });
};
const newTrainer = (r: Radio, lateMs = 0) => peripheral(r, 'KICKR CORE', {
  [FTMS_SERVICE]: { [CHAR.controlPoint]: (ch, b) => { if (b) say(ch, 0x80, b[0], 1); }, [CHAR.indoorBikeData]: () => {} },
  [ZWIFT_SERVICES[0]]: { [RIDE_UUIDS.syncRx]: () => {}, [RIDE_UUIDS.syncTx]: () => {} },
}, lateMs);
const newSide = (r: Radio, side: string, lateMs = 0) => peripheral(r, side, { [ZWIFT_SERVICES[0]]: { [RIDE_UUIDS.async]: () => {}, [RIDE_UUIDS.syncRx]: () => {} } }, lateMs);
async function up<T>(connecting: Promise<T>): Promise<T> { await run(4); return connecting; }
/** Runs until `ok`, and says how many seconds that took. */
async function until(ok: () => unknown, max = 90) { let s = 0; for (; !ok() && s < max; s += 0.1) await run(0.1); return s; }

it('lets the trainer reconnect at once when the strap drops again before its first beat', async () => {
  const radio = newRadio(), s = newStrap(radio), t = newTrainer(radio);
  const strap = await up(HeartRateMonitor.connectDevice(s.device)), trainer = await up(FtmsTrainer.connectDevice(t.device));
  const live = { strap: true, trainer: true };
  strap.onStatus((x) => { live.strap = x.connected; }); trainer.onStatus((x) => { live.trainer = x.connected; });
  s.worn.on = false; s.drop(); await run(3.3); s.worn.on = true; s.drop();
  await run(0.7); t.drop();
  expect(await until(() => live.trainer)).toBeLessThan(4); // was 14 s: the strap's wait for a beat held the radio
  expect(await until(() => live.strap)).toBeLessThan(6);
  expect(radio.clashes).toEqual([]);
  await strap.disconnect(); await trainer.disconnect();
});

it('says the same as before when a new strap keeps dropping, only sooner', async () => {
  const s = newStrap(newRadio()); s.worn.on = false; const steps: string[] = [], began = Date.now();
  const failed = expect(HeartRateMonitor.connectDevice(s.device, (x) => steps.push(x))).rejects.toThrow('waiting for heart rate timed out after 15s');
  for (let i = 0; i < 2; i++) { await until(() => steps.at(-1) === 'waiting for heart rate'); await run(1); s.drop(); await run(1); }
  await failed; expect(Date.now() - began).toBeLessThan(8000);
  const once = ['connecting GATT', 'finding HR service', 'finding HR characteristic', 'subscribing', 'waiting for heart rate'];
  expect(steps).toEqual([...once, 'Waiting 2s before reconnecting', ...once]);
  await run(60); expect([s.connected, s.listeners.size, vi.getTimerCount()]).toEqual([false, 0, 0]);
});

// A bridge that keeps a dropped device's call open for 6 s and then says it worked: the next device waits for that.
it.each(['connect', 'getPrimaryService', 'getCharacteristic', 'startNotifications'])('does not start on the trainer while the strap still has %s open', async (what) => {
  const radio = newRadio(), s = newStrap(radio, 6000), t = newTrainer(radio);
  const strap = await up(HeartRateMonitor.connectDevice(s.device)), trainer = await up(FtmsTrainer.connectDevice(t.device));
  s.drop(); await until(() => s.open === what); expect(s.open).toBe(what);
  s.drop(); t.drop(); const calls = t.calls.length;
  await run(5.9); expect(t.calls).toHaveLength(calls);
  await run(30); expect(t.connected && s.connected).toBe(true); expect(radio.clashes).toEqual([]);
  s.drop(); await until(() => s.open === what); s.drop(); await run(6.5); // it succeeds after all
  await strap.disconnect(); await trainer.disconnect(); await run(30); expect([s.connected, s.listening.size, s.listeners.size, t.listeners.size, vi.getTimerCount()]).toEqual([false, 0, 0, 0, 0]);
});

it('gets every device back after drops in any order, one call at a time, and leaves nothing behind', async () => {
  for (let seed = 1; seed <= 25; seed++) {
    let x = seed * 7919; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    const radio = newRadio(), late = seed % 2 ? 0 : 3000;
    const s = newStrap(radio, late), t = newTrainer(radio, late), l = newSide(radio, 'left', late), r = newSide(radio, 'right', late), all = [s, t, l, r];
    const made = [await up(HeartRateMonitor.connectDevice(s.device)), await up(FtmsTrainer.connectDevice(t.device)), await up(ZwiftRideController.connectDevice(l.device)), await up(ZwiftRideController.connectDevice(r.device))];
    for (let i = 0; i < 12; i++) {
      const p = all[Math.floor(rnd() * 4)]; if (rnd() < 0.3) { p.leave(); setTimeout(() => { p.away = false; }, rnd() * 9000); } else p.drop();
      s.worn.on = rnd() < 0.7; await run(rnd() * 5);
    }
    s.worn.on = true; for (const p of all) p.away = false;
    await run(150); expect(all.map((p) => p.connected), `seed ${seed}`).toEqual([true, true, true, true]);
    if (seed % 3 === 0) all[seed % 4].drop(); // the rider leaves just as one drops
    await Promise.all(made.map((d) => d.disconnect())); await run(30);
    expect([radio.clashes, all.map((p) => +p.connected + p.listening.size + p.listeners.size), vi.getTimerCount()], `seed ${seed}`).toEqual([[], [0, 0, 0, 0], 0]);
  }
}, 15000);
