/** One setup/teardown transaction at a time across peripherals; notifications remain concurrent. */
let tail: Promise<unknown> = Promise.resolve();
let nextAttempt = 0;
// A timed-out promise is not native cancellation. Never stack connect() on the same device.
const pendingGatt = new Map<string, Set<Promise<unknown>>>();
async function awaitPreviousGatt(device: BluetoothDevice, signal: AbortSignal): Promise<void> {
  const pending = pendingGatt.get(device.id);
  if (!pending?.size) return;
  const timer = new AbortController();
  const cancel = () => timer.abort();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await Promise.race([Promise.allSettled([...pending]), pause(5000, timer.signal).then(() => {
      throw new Error('Previous GATT connection is still settling; wait before retrying');
    })]);
    if (signal.aborted) throw new ConnectionCancelled();
  } finally { timer.abort(); signal.removeEventListener('abort', cancel); }
}
const entries: string[] = [];
export function bluetoothLog(message: string): void {
  entries.push(`${new Date().toISOString()} ${message}`);
  if (entries.length > 600) entries.shift();
}
export function bluetoothLogText(): string {
  return `Wattcade Bluetooth log\n${typeof navigator === 'undefined' ? '' : navigator.userAgent}\n${typeof location === 'undefined' ? '' : location.origin}\n${entries.join('\n')}\n`;
}
export function bluetoothError(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : `rejected with ${String(e)} (${typeof e})`;
}
export class ConnectionCancelled extends Error {
  constructor() { super('Connection canceled'); this.name = 'AbortError'; }
}
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ConnectionCancelled()); return; }
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(new ConnectionCancelled()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}
// Looking for a device the reconnects gave up on (ConnectionLifecycle.look) comes last: it starts only while nothing below
// is going on, and stops at once when something does.
let goingFirst = 0;
let looking: AbortController | undefined;
let lookTail: Promise<unknown> = Promise.resolve();
function goFirst(): () => void { goingFirst++; looking?.abort(); return () => { goingFirst--; }; }
const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
export function serializeBluetooth<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const run = () => { if (signal?.aborted) throw new ConnectionCancelled(); return operation(); };
  const work = tail.then(run, run); tail = work.catch(() => {});
  const over = goFirst(); void work.then(over, over);
  return work;
}
/** Opens the browser's device picker. Call it inside the rider's tap. */
export async function pickDevice(options: RequestDeviceOptions): Promise<BluetoothDevice> {
  const over = goFirst();
  try { return await navigator.bluetooth.requestDevice(options); } finally { over(); }
}
export interface ConnectionOptions { signal?: AbortSignal; beforeConnect?: () => Promise<void> }
export class Attempt {
  readonly id = ++nextAttempt;
  private pending = new Set<Promise<unknown>>();
  valid = true;
  private endWait: (() => void) | undefined;
  constructor(readonly device: BluetoothDevice, readonly signal: AbortSignal, private report: (s: string) => void, private quiet = false) {}
  check(): void { if (!this.valid || this.signal.aborted) throw new ConnectionCancelled(); }
  /**
   * The device is gone. Native calls are left alone: the browser ends them itself, and until it has, they hold the radio and so
   * the queue. A wait for the device's own data has nothing behind it, so it ends now instead of sitting out its time.
   */
  drop(): void { this.valid = false; if (this.endWait) { this.log('dropped while waiting'); this.endWait(); } }
  log(s: string): void { if (!this.quiet) bluetoothLog(`${this.device.name ?? 'BLE'} [${this.device.id}] attempt ${this.id}: ${s}`); }
  async step<T>(name: string, operation: () => Promise<T>, ms = 8000, nativeOperation = true): Promise<T> {
    this.check(); this.report(name); this.log(`${name}: start`);
    const native = Promise.resolve().then(() => { this.check(); return operation(); });
    if (nativeOperation) this.pending.add(native);
    if (name === 'connecting GATT') {
      const pending = pendingGatt.get(this.device.id) ?? new Set<Promise<unknown>>();
      pending.add(native); pendingGatt.set(this.device.id, pending);
      const settled = () => { pending.delete(native); if (!pending.size) pendingGatt.delete(this.device.id); };
      void native.then(settled, settled);
    }
    let finished = false;
    void native.then(() => { this.pending.delete(native); if (finished) this.log(`${name}: late completion`); }, e => { this.pending.delete(native); if (finished) this.log(`${name}: late ${bluetoothError(e)}`); });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: () => void = () => {};
    try {
      const result = await Promise.race([native, new Promise<never>((_, reject) => {
        cancel = () => reject(new ConnectionCancelled());
        this.signal.addEventListener('abort', cancel, { once: true });
        const late = () => reject(new Error(`${name} timed out after ${ms / 1000}s`));
        timer = setTimeout(late, ms); if (!nativeOperation) this.endWait = late;
      })]);
      this.check(); this.log(`${name}: complete`); return result;
    } catch (e) { this.log(`${name}: ${bluetoothError(e)}`); throw e; }
    finally { finished = true; this.endWait = undefined; clearTimeout(timer); this.signal.removeEventListener('abort', cancel); }
  }
  async drain(): Promise<void> {
    if (!this.pending.size) return;
    // disconnect() must abort native GATT; bound the wait for bridges that don't settle promptly.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.allSettled([...this.pending]), new Promise<void>(resolve => { timer = setTimeout(resolve, 2000); })]);
    clearTimeout(timer);
    if (this.pending.size) this.log('native operation still pending after cancellation grace');
  }
}
export class ConnectionLifecycle {
  private abort = new AbortController();
  private active: Promise<void> | undefined;
  private attempt: Attempt | undefined;
  private ready = false;
  private closed = false;
  /** The reconnects gave up; look() goes on. How often it has looked, and when it last found the device. */
  private lost = false;
  private looks = 0;
  private foundAt = 0;
  private externalCancel = () => { void this.close(); };
  constructor(private device: BluetoothDevice, private cleanup: (closing?: boolean) => void, private options: ConnectionOptions = {}) {
    options.signal?.addEventListener('abort', this.externalCancel, { once: true });
    if (options.signal?.aborted) void this.close();
  }
  /** True if the rider has already been told that the device is lost: a look that fails is not worth a word. */
  disconnected(): boolean { this.attempt?.drop(); return this.lost; }
  get isClosed(): boolean { return this.closed; }
  get isReady(): boolean { return this.ready && !this.closed && !this.active && !this.lost; }
  check(): void { if (this.closed) throw new ConnectionCancelled(); }
  connect(setup: (a: Attempt) => Promise<void>, progress: (s: string) => void = () => {}, retries = 1): Promise<void> {
    if (this.active) return this.active;
    if (this.closed) return Promise.reject(new ConnectionCancelled());
    const work = this.run(setup, progress, retries);
    this.active = work;
    const first = goFirst(), over = () => { this.active = undefined; first(); };
    void work.then(over, over);
    return work;
  }
  recover(setup: (a: Attempt) => Promise<void>, progress: (s: string) => void): void {
    if (!this.isReady) return;
    const giveUp = () => {
      this.lost = true; progress('Reconnect failed — tap to retry');
      void this.look(setup).catch(() => { /* closed while looking */ });
    };
    // Found by a look less than a minute ago: the device comes and goes, so go on looking instead of starting over.
    if (Date.now() - this.foundAt < 60000) { giveUp(); return; }
    void this.connect(setup, progress, 3).catch(e => {
      bluetoothLog(`${this.device.name ?? 'BLE'} recovery stopped: ${bluetoothError(e)}`);
      if (!this.closed) { this.looks = 0; giveUp(); }
    });
  }
  /**
   * The same looks for a device that has not answered since the page opened: `heard` is the try, `may` says whether now is a
   * good time. Resolves once the device is there. Aborting leaves its connection alone, since someone else may have made it.
   */
  find(heard: (a: Attempt) => Promise<void>, may: () => boolean, signal: AbortSignal): Promise<void> {
    signal.addEventListener('abort', () => { this.closed = true; this.abort.abort(); }, { once: true });
    return this.look(heard, may);
  }
  /** One ordinary try now and then, for as long as the device stays away. Silent, so the rider's buttons stay as they are. */
  private async look(setup: (a: Attempt) => Promise<void>, may: () => boolean = () => true): Promise<void> {
    const name = `${this.device.name ?? 'BLE'} [${this.device.id}]`;
    let last = '';
    for (;;) {
      const n = this.looks++;
      await pause(n < 20 ? 15000 : n < 40 ? 30000 : 60000, this.abort.signal);
      const turn = lookTail.then(() => this.lookOnce(setup, may)); // lost devices take turns
      lookTail = turn.catch(() => {});
      try { await turn; bluetoothLog(`${name}: back after ${n + 1} looks`); return; }
      catch (e) { this.check(); const why = bluetoothError(e); if (why !== last) bluetoothLog(`${name}: still away: ${last = why}`); }
    }
  }
  private async lookOnce(setup: (a: Attempt) => Promise<void>, may: () => boolean): Promise<void> {
    while (goingFirst || pageHidden() || !may()) await pause(1000, this.abort.signal);
    this.check();
    if (pendingGatt.has(this.device.id)) throw new Error('Previous GATT connection is still settling');
    const look = new AbortController(), stop = () => look.abort(); looking = look;
    this.abort.signal.addEventListener('abort', stop, { once: true });
    const watch = setInterval(() => { if (!may()) stop(); }, 1000);
    const work = tail.then(() => this.setupOnce(setup, () => {}, look.signal, true)); tail = work.catch(() => {});
    try { await work; } finally { looking = undefined; clearInterval(watch); this.abort.signal.removeEventListener('abort', stop); }
  }
  private async setupOnce(setup: (a: Attempt) => Promise<void>, progress: (s: string) => void, signal: AbortSignal, quiet = false): Promise<void> {
    this.check(); const a = new Attempt(this.device, signal, progress, quiet); this.attempt = a;
    try { await awaitPreviousGatt(this.device, signal); a.check(); await setup(a); a.check(); this.ready = true; this.lost = false; if (quiet) this.foundAt = Date.now(); }
    catch (e) {
      a.valid = false; this.cleanup();
      try { this.device.gatt?.disconnect(); } catch { /* bridge may already be closed */ }
      await a.drain();
      // Keep other setup transactions out while the native bridge processes cancellation.
      await pause(500);
      throw e;
    } finally { a.valid = false; this.attempt = undefined; }
  }
  private async run(setup: (a: Attempt) => Promise<void>, progress: (s: string) => void, retries: number): Promise<void> {
    for (let n = 0; ; n++) {
      this.check();
      if (n || this.ready) {
        const seconds = [2, 4, 8, 15][Math.min(this.ready ? n : n - 1, 3)];
        progress(`Waiting ${seconds}s before reconnecting`);
        await pause(seconds * 1000, this.abort.signal);
      }
      const queued = serializeBluetooth(() => this.setupOnce(setup, progress, this.abort.signal), this.abort.signal);
      try { await queued; return; }
      catch (e) { if (this.closed || n >= retries) throw e; }
    }
  }
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true; this.ready = false; this.abort.abort();
    if (this.attempt) this.attempt.valid = false;
    this.options.signal?.removeEventListener('abort', this.externalCancel);
    this.cleanup(true);
    bluetoothLog(`${this.device.name ?? 'BLE'} [${this.device.id}]: intentional disconnect`);
    // Abort immediately; the active transaction retains the queue during cancellation grace.
    try { this.device.gatt?.disconnect(); } catch { /* already disconnected */ }
  }
}
