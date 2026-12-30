// Thin Web Bluetooth glue for the Zwift Ride V1 controller. Byte logic lives in codec.ts.
import type { ControllerDevice, ControllerRawState } from '../../contracts';
import { Attempt, ConnectionLifecycle, pickDevice, type ConnectionOptions } from '../bluetooth/lifecycle';
import {
  parseRideMessage, identifyRideSide, rideSideConfidence, type RideSide, PolarityDetector, firmwareAtLeast, pickCharacteristics, startsWithRideOn,
  ZWIFT_SERVICES, RIDE_ON,
} from './codec';

type StatusCb = (s: { connected: boolean; firmware?: string; battery?: number; warning?: string; detail?: string }) => void;

// Bluefy rejects some request shapes immediately with a bare non-Error value (e.g. `2`). A plain name filter works but
// grants no services (getPrimaryService then fails "Unable to find service that satisfies request options"), and numeric
// optionalServices [0xfc82] were rejected, so try the full 128-bit string forms first. Rejects are immediate so the gesture survives.
export const RIDE_REQUEST_OPTIONS: RequestDeviceOptions = {
  filters: [{ namePrefix: 'Zwift' }], optionalServices: ZWIFT_SERVICES,
};
const RIDE_FALLBACK_OPTIONS: RequestDeviceOptions[] = [
  { filters: [{ namePrefix: 'Zwift' }], optionalServices: [ZWIFT_SERVICES[0]] },
  { filters: [{ namePrefix: 'Zwift' }], optionalServices: [ZWIFT_SERVICES[1]] },
  { filters: [{ namePrefix: 'Zwift' }] },
];
export async function requestRideDevice(): Promise<BluetoothDevice> {
  const errs: string[] = [];
  for (const opts of [RIDE_REQUEST_OPTIONS, ...RIDE_FALLBACK_OPTIONS]) {
    try { return await pickDevice(opts); }
    catch (e) {
      if ((e as { name?: string })?.name === 'NotFoundError') throw e; // user cancelled the picker
      errs.push(`${JSON.stringify(opts)} -> ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    }
  }
  throw new Error('Could not open the Bluetooth picker. ' + errs.join(' | '));
}
const FW_WARNING = 'Ride V2 firmware (>=1.3.0) is locked to Zwift and may not work. Do not update the controller firmware through Zwift.';

export class ZwiftRideController implements ControllerDevice {
  private stateCbs = new Set<(s: ControllerRawState) => void>();
  private statusCbs = new Set<StatusCb>();
  private logCbs = new Set<(line: string) => void>();
  private polarity = new PolarityDetector();
  private buttons: ControllerRawState['buttons'] = new Set();
  private packets = 0; private lastStatusHex = '';
  private side?: RideSide;
  private confidence = 0;
  private peakL = { value: 0, hex: '' };
  private peakR = { value: 0, hex: '' };
  private lastPacket = 0;
  private firmware?: string; private battery?: number; private warning?: string;
  private lifecycle: ConnectionLifecycle;
  private cleanups: Array<() => void> = [];

  private constructor(readonly device: BluetoothDevice, options: ConnectionOptions) {
    this.lifecycle = new ConnectionLifecycle(device, closing => { this.teardown(); if (closing) device.removeEventListener('gattserverdisconnected', this.onDisconnected); }, options);
    device.addEventListener('gattserverdisconnected', this.onDisconnected);
  }

  static async connectDevice(device: BluetoothDevice, options: ConnectionOptions = {}, progress: (step: string) => void = () => {}): Promise<ZwiftRideController> {
    const c = new ZwiftRideController(device, options);
    try { await c.lifecycle.connect(a => c.setup(a), progress); } catch (e) { await c.disconnect(); throw e; }
    return c;
  }

  onState(cb: (s: ControllerRawState) => void) { this.stateCbs.add(cb); return () => { this.stateCbs.delete(cb); }; }
  onStatus(cb: StatusCb) { this.statusCbs.add(cb); return () => { this.statusCbs.delete(cb); }; }
  onLog(cb: (line: string) => void) { this.logCbs.add(cb); return () => { this.logCbs.delete(cb); }; }
  stats() { return { packets: this.packets, lastStatusHex: this.lastStatusHex }; }

  diagnostics() {
    const age = this.packets ? Math.round((performance.now() - this.lastPacket) / 1000) + 's ago' : 'never';
    return [
      `packets ${this.packets}, last ${age}, last status ${this.lastStatusHex || '--'}`,
      `peak L ${this.peakL.value} [${this.peakL.hex || '--'}]`,
      `peak R ${this.peakR.value} [${this.peakR.hex || '--'}]`,
    ].join(', ');
  }

  async disconnect(): Promise<void> {
    this.device.removeEventListener('gattserverdisconnected', this.onDisconnected);
    await this.lifecycle.close();
    this.emitStatus({ connected: false });
  }

  private log(s: string) { for (const cb of this.logCbs) cb(s); }
  // Setup can receive input and read battery/firmware before the group subscribes.
  get info() { return { side: this.side, firmware: this.firmware, battery: this.battery, warning: this.warning }; }
  private emitStatus(s: { connected: boolean; detail?: string }) {
    const full = { ...s, ...this.info };
    for (const cb of this.statusCbs) cb(full);
  }
  private teardown() { for (const c of this.cleanups.splice(0)) { try { c(); } catch { /* ignore */ } } }

  private async setup(a: Attempt) {
    this.teardown();
    this.polarity = new PolarityDetector();
    const server = await a.step('connecting GATT', () => this.device.gatt!.connect(), 15000);
    const chars = await this.findRideService(server, a);
    const pick = pickCharacteristics(chars);
    this.log(`chars: ${chars.map((c) => c.uuid).join(', ')}`);
    if (pick.fallback.length) this.log('fallback characteristics: ' + pick.fallback.join(' '));
    const byUuid = (u?: string) => chars.find((c) => c.uuid.toLowerCase() === u?.toLowerCase());
    const asyncC = byUuid(pick.async); const txC = byUuid(pick.syncTx); const rxC = byUuid(pick.syncRx);
    if (!asyncC || !rxC) throw new Error('Zwift Ride: required characteristics not found');

    let subscribed = true; this.cleanups.push(() => { subscribed = false; });
    const onAsync = (ev: Event) => { if (subscribed) this.onData(valueOf(ev), 'async'); };
    const onTx = (ev: Event) => { if (subscribed) this.onData(valueOf(ev), 'syncTx'); };
    asyncC.addEventListener('characteristicvaluechanged', onAsync);
    this.cleanups.push(() => asyncC.removeEventListener('characteristicvaluechanged', onAsync));
    await a.step('subscribing (controller)', () => asyncC.startNotifications());
    if (txC) {
      txC.addEventListener('characteristicvaluechanged', onTx);
      this.cleanups.push(() => txC.removeEventListener('characteristicvaluechanged', onTx));
      await a.step('subscribing (sync)', () => txC.startNotifications());
    }
    await a.step('starting controller stream', () => this.handshake(rxC));
    await this.readInfo(server, a);
    a.check();
    // Some bridges can lose a disconnect event. Only trust an observed
    // true → false transition, never silence from an idle controller.
    if (this.device.gatt?.connected) {
      const watch = setInterval(() => {
        if (this.lifecycle.isReady && this.device.gatt?.connected === false) {
          this.log('GATT disconnected without an event');
          this.onDisconnected();
        }
      }, 2000);
      this.cleanups.push(() => clearInterval(watch));
    }
    this.emitStatus({ connected: true });
  }

  /**
   * Firmware differs in how it exposes the Ride service: some expose 0xFC82 (what it advertises),
   * others the 128-bit 00000001-19ca-… service. Try both, then scan every service for 19ca characteristics.
   */
  private async findRideService(server: BluetoothRemoteGATTServer, a: Attempt) {
    const tried: string[] = [];
    for (const id of ZWIFT_SERVICES) {
      try {
        const svc = await a.step('finding controller service', () => server.getPrimaryService(id));
        const chars = await a.step('finding controller characteristics', () => svc.getCharacteristics());
        if (this.usable(chars)) { this.log(`using service ${svc.uuid}`); return chars; }
        tried.push(`${svc.uuid}: no usable characteristics [${this.describe(chars)}]`);
      } catch (e) { tried.push(`${id}: ${String(e)}`); }
    }
    let services: BluetoothRemoteGATTService[] = [];
    try { services = await a.step('listing controller services', () => server.getPrimaryServices()); } catch (e) { tried.push('getPrimaryServices: ' + String(e)); }
    for (const svc of services) {
      try {
        const chars = await a.step('finding controller characteristics', () => svc.getCharacteristics());
        if (this.usable(chars)) { this.log(`using scanned service ${svc.uuid}`); return chars; }
        tried.push(`${svc.uuid}: [${this.describe(chars)}]`);
      } catch (e) { tried.push(`${svc.uuid}: chars ${String(e)}`); }
    }
    for (const t of tried) this.log('service lookup: ' + t);
    throw new Error(`Zwift Ride service not usable on "${this.device.name ?? 'device'}" (visible services: ${services.map((s) => s.uuid).join(', ') || 'none'}; tried: ${tried.join(' | ')})`);
  }

  private usable(chars: BluetoothRemoteGATTCharacteristic[]): boolean {
    const p = pickCharacteristics(chars);
    return !!p.async && !!p.syncRx;
  }
  private describe(chars: BluetoothRemoteGATTCharacteristic[]): string {
    return chars.map((c) => `${c.uuid.slice(0, 8)}:${(['notify', 'indicate', 'write', 'writeWithoutResponse', 'read'] as const).filter((k) => c.properties[k]).join('+')}`).join(', ') || 'none';
  }

  private async handshake(rx: BluetoothRemoteGATTCharacteristic) {
    if (rx.writeValueWithoutResponse) await rx.writeValueWithoutResponse(RIDE_ON as BufferSource);
    else await rx.writeValue(RIDE_ON as BufferSource);
  }

  private async readInfo(server: BluetoothRemoteGATTServer, a: Attempt) {
    try {
      const di = await a.step('finding device information', () => server.getPrimaryService(0x180a));
      const ch = await a.step('finding firmware', () => di.getCharacteristic(0x2a26));
      const v = await a.step('reading firmware', () => ch.readValue());
      this.firmware = new TextDecoder().decode(v).replace(/\0/g, '').trim();
      if (firmwareAtLeast(this.firmware, '1.3.0')) this.warning = FW_WARNING;
    } catch (e) { this.log('firmware read failed: ' + String(e)); }
    try {
      const bs = await a.step('finding battery service', () => server.getPrimaryService(0x180f));
      const ch = await a.step('finding battery', () => bs.getCharacteristic(0x2a19));
      this.battery = (await a.step('reading battery', () => ch.readValue())).getUint8(0);
    } catch (e) { this.log('battery read failed: ' + String(e)); }
  }

  private onData(dv: DataView, from: string) {
    if (this.lifecycle.isClosed) return;
    const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    this.packets++; this.lastPacket = performance.now();
    if (from === 'syncTx' || startsWithRideOn(bytes)) { this.log(`${from}: ${hex(bytes)}`); return; }
    const m = parseRideMessage(bytes);
    if (bytes[0] === 0x23) this.lastStatusHex = hex(bytes);
    if (m.kind === 'battery') { this.battery = m.pct; if (this.lifecycle.isReady) this.emitStatus({ connected: true }); return; }
    if (m.kind === 'other') { this.log(`other opcode 0x${m.opcode.toString(16)}${m.malformed ? ' (malformed)' : ''}: ${hex(bytes)}`); return; }
    if (m.buttonMapRaw !== null) {
      if (this.polarity.feed(m.buttonMapRaw)) this.log('polarity flipped (>8 buttons pressed at start)');
      this.buttons = this.polarity.decode(m.buttonMapRaw);
    }
    // proto3 omits zero values, so a missing paddle entry means 0.
    const s: ControllerRawState = { buttons: this.buttons, paddleL: m.paddles[0] ?? 0, paddleR: m.paddles[1] ?? 0 };
    // Keep just the strongest packet on each channel for post-ride diagnosis.
    if (Math.abs(s.paddleL) > Math.abs(this.peakL.value)) this.peakL = { value: s.paddleL, hex: this.lastStatusHex };
    if (Math.abs(s.paddleR) > Math.abs(this.peakR.value)) this.peakR = { value: s.paddleR, hex: this.lastStatusHex };
    if (this.confidence < 3) {
      const side = identifyRideSide(s);
      const confidence = side ? rideSideConfidence(s) : 0;
      if (confidence > this.confidence) {
        const changed = this.side !== side;
        this.side = side;
        this.confidence = confidence;
        if (changed && this.lifecycle.isReady) this.emitStatus({ connected: true });
      }
    }
    for (const cb of this.stateCbs) cb(s);
  }

  private onDisconnected = () => {
    if (this.lifecycle.isClosed) return;
    if (this.lifecycle.isReady) this.log(`disconnected: ${this.diagnostics()}`);
    const lost = this.lifecycle.disconnected(); this.teardown();
    this.buttons = new Set();
    for (const cb of this.stateCbs) cb({ buttons: this.buttons, paddleL: 0, paddleR: 0 });
    if (lost) return;
    this.emitStatus({ connected: false, detail: 'Reconnecting' });
    this.lifecycle.recover(a => this.setup(a), detail => this.emitStatus({ connected: false, detail }));
  };
}

function valueOf(ev: Event): DataView { return (ev.target as BluetoothRemoteGATTCharacteristic).value!; }
function hex(b: Uint8Array) { return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' '); }
