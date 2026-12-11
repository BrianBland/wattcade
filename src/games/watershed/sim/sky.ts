// The sky half of the water cycle, before the river: Evaporation → Cloud → Rain. Pure and deterministic (rng injected).
//
//  - Evaporation: over the sea, steer a column of rising vapor into drifting patches of sunlight. Cadence and power
//    lift vapor; sunlight doubles it. Vapor becomes the cloud.
//  - Cloud: the cloud drifts inland up the valley; cloudlets blow down the valley toward it, wandering across, more
//    than it can catch (often in pairs on opposite sides): chase them across the valley to soak up as many as you can.
//    Bigger cloud = more rain later.
//  - Rain: the cloud hangs over the peaks; the sim spawns real water parcels under it (so streams form on their own).
//    Where it rained most is where the spring rises for the river.
//
// Steering is in the cloud's frame like the salmon run (it faces upstream, −y): steer/nudge > 0 = its right = −x.

export interface SkyParams {
  evapRate: number;        // vapor per second at 1.0 FTP, cadNorm 0.5, out of the sun
  sunBonus: number;        // multiplier inside a sunlit patch
  steerRate: number;       // cells/s (d-pad/paddles)
  shiftStep: number;       // cells per shifter click
  puffEvery: number;       // mean seconds between cloudlet spawns
  puffPair: number;        // chance a spawn is a pair on opposite sides of the valley (you can't have both)
  puffSize: number;        // vapor per cloudlet
  puffFall: number;        // how fast cloudlets blow down the valley toward the cloud (rows/s)
  puffDrift: number;       // how fast they wander across it (cells/s)
  catchK: number;          // catch radius = cloud radius × catchK + the cloudlet's own (about its drawn size)
  refSize: number;         // cloud size that rains at 100 %
}
export const DEFAULT_SKY: SkyParams = {
  evapRate: 0.25, sunBonus: 2.2, steerRate: 14, shiftStep: 4,
  puffEvery: 1, puffPair: 0.5, puffSize: 0.4, puffFall: 3.5, puffDrift: 7, catchK: 0.5, refSize: 80,
};
/** A cloudlet's own radius (cells; the renderer draws it this size). */
export const puffRadius = (size: number) => 0.9 + Math.sqrt(size) * 0.6;

export interface SunSpot { x: number; r: number; phase: number; speed: number }
/** A cloudlet: position and velocity (cells), `age` alive, `done` seconds since it was caught or missed. */
export interface Puff { id: number; x: number; y: number; vx: number; vy: number; size: number; state: 'ahead' | 'caught' | 'missed'; age: number; done: number; wob: number }
export type SkyCue = { type: 'sunlit' } | { type: 'puff'; size: number } | { type: 'puffMissed' };

export class Sky {
  vapor = 0;
  /** Across-valley position of the vapor column (evaporation) / the cloud (cloud, rain). */
  x: number;
  /** Downstream position of the cloud. */
  y: number;
  size = 0;
  rained = 0;
  puffsCaught = 0; puffsMissed = 0;
  inSun = false;
  sun: SunSpot[] = [];
  puffs: Puff[] = [];
  private rainX = 0; private nextPuff = 1; private puffId = 0; private t = 0; private lastY = -1;
  /** Rain received per column across the valley (for placing springs). */
  readonly rainHist: Float32Array;

  constructor(private nx: number, private ny: number, private coastY: number, private rng: () => number) {
    this.x = nx / 2; this.y = coastY + 8;
    this.rainHist = new Float32Array(nx);
    for (let k = 0; k < 3; k++) this.sun.push({ x: nx / 2, r: 5 + this.rng() * 2, phase: this.rng() * Math.PI * 2, speed: 0.05 + this.rng() * 0.06 });
  }

  /** The sea row the evaporation column stands on. */
  get seaY(): number { return Math.min(this.ny - 4, this.coastY + 10); }
  /** Cloud radius in cells (grows with size). */
  get radius(): number { return Math.min(14, 4 + Math.sqrt(Math.max(0, this.size)) * 0.9); }
  /** Rain multiplier from cloud size. */
  rainFactor(p: SkyParams): number { return Math.min(1.5, 0.5 + 0.5 * this.size / p.refSize); }
  /**
   * Springs rise where it rained most: up to three peaks of the (smoothed) rain-per-column histogram, at least 12 cells
   * apart and at least 25 % of the biggest; shares are proportional to the rain under each. Largest first.
   */
  springs(): Array<{ x: number; share: number }> {
    const n = this.nx, sm = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let d = -4; d <= 4; d++) { const k = i + d; if (k >= 0 && k < n) { a += this.rainHist[k]; c++; } } sm[i] = a / c; }
    const max = Math.max(...sm);
    if (max <= 0) return [{ x: n / 2, share: 1 }];
    const peaks: Array<{ x: number; v: number }> = [];
    const order = Array.from(sm.keys()).sort((a, b) => sm[b] - sm[a]);
    for (const i of order) {
      if (sm[i] < max * 0.25 || peaks.length >= 3) break;
      if (i < 12 || i > n - 13) continue;
      if (peaks.every((p) => Math.abs(p.x - i) >= 12)) peaks.push({ x: i, v: sm[i] });
    }
    if (!peaks.length) peaks.push({ x: Math.round(this.springX()), v: 1 });
    const tot = peaks.reduce((a, p) => a + p.v, 0);
    return peaks.map((p) => ({ x: p.x, share: p.v / tot }));
  }

  /** Where the spring should rise: the rain-weighted mean x (centre if it never rained). */
  springX(): number { return this.rained > 0 ? this.rainX / this.rained : this.nx / 2; }

  private steer(dt: number, steer: number, nudge: number, target: number | null, p: SkyParams) {
    if (target !== null) this.x += Math.max(-p.steerRate * dt, Math.min(p.steerRate * dt, target - this.x));
    else this.x -= steer * p.steerRate * dt + nudge * p.shiftStep;
    this.x = Math.max(10, Math.min(this.nx - 10, this.x));
  }

  evaporate(dt: number, inp: { cadNorm: number; power: number; steer: number; nudge: number; autopilot: boolean }, p: SkyParams): SkyCue[] {
    this.t += dt;
    for (const s of this.sun) s.x = this.nx / 2 + Math.sin(this.t * s.speed + s.phase) * (this.nx / 2 - 14);
    const near = this.sun.reduce((a, s) => (Math.abs(s.x - this.x) < Math.abs(a.x - this.x) ? s : a));
    this.steer(dt, inp.steer, inp.nudge, inp.autopilot ? near.x : null, p);
    const was = this.inSun;
    this.inSun = Math.abs(near.x - this.x) < near.r;
    const rate = p.evapRate * Math.max(0, inp.power) * (0.6 + 0.8 * inp.cadNorm) * (this.inSun ? p.sunBonus : 1);
    this.vapor += rate * dt;
    this.size = this.vapor;
    this.y = this.seaY;
    return this.inSun && !was ? [{ type: 'sunlit' }] : [];
  }

  /** Radius within which the cloud soaks up cloudlet `q` (cells). */
  catchR(q: Puff, p: SkyParams, reach = 1): number { return (this.radius * p.catchK + puffRadius(q.size)) * reach; }

  /** `k` = 0..1 progress through the cloud block (the cloud drifts from the coast to the peaks). */
  drift(dt: number, k: number, inp: { steer: number; nudge: number; autopilot: boolean; reach?: number }, p: SkyParams): SkyCue[] {
    const cues: SkyCue[] = [];
    this.t += dt;
    this.y = this.seaY + (10 - this.seaY) * Math.min(1, k);
    const up = this.lastY < 0 ? 0 : Math.max(0, (this.lastY - this.y) / Math.max(1e-3, dt)); this.lastY = this.y;
    const lo = 8, hi = this.nx - 8;
    this.nextPuff -= dt;
    if (this.nextPuff <= 0 && this.y > 24) {
      this.nextPuff = p.puffEvery * (0.6 + 0.8 * this.rng());
      const x0 = 12 + this.rng() * (this.nx - 24);
      const xs = this.rng() < p.puffPair ? [x0, Math.min(this.nx - 12, Math.max(12, this.nx - x0 + (this.rng() - 0.5) * 10))] : [x0];
      // a pair arrives together, drifting apart: you can't have both
      const vy = p.puffFall * (0.7 + 0.6 * this.rng()), vx = (this.rng() - 0.5) * 2 * p.puffDrift;
      for (const x of xs) {
        this.puffs.push({ id: ++this.puffId, x, y: Math.max(2, this.y - 30), vx: xs.length > 1 ? Math.sign(x - this.nx / 2 || 1) * Math.abs(vx) : vx, vy,
          size: p.puffSize * (0.7 + 0.6 * this.rng()), state: 'ahead', age: 0, done: 0, wob: this.rng() * Math.PI * 2 });
      }
    }
    // autopilot: the soonest cloudlet it can still reach (where it will be when it gets here)
    let target: number | null = null;
    if (inp.autopilot) {
      let best = Infinity;
      for (const q of this.puffs) {
        if (q.state !== 'ahead' || q.y > this.y) continue;
        const ta = (this.y - q.y) / Math.max(0.5, q.vy + up), px = Math.min(hi, Math.max(lo, q.x + q.vx * ta));
        if (Math.abs(px - this.x) - this.catchR(q, p) <= p.steerRate * ta && ta < best) { best = ta; target = px; }
      }
      if (target === null) target = this.nx / 2;
    }
    this.steer(dt, inp.steer, inp.nudge, target, p);
    for (const q of this.puffs) {
      q.age += dt;
      if (q.state !== 'ahead') q.done += dt;
      if (q.state !== 'caught') {
        // they blow down the valley, wandering across it (and off the valley walls)
        q.x += (q.vx + Math.cos(q.age * 1.3 + q.wob) * p.puffDrift * 0.5) * dt;
        q.y += q.vy * dt;
        if (q.x < lo || q.x > hi) { q.x = Math.min(hi, Math.max(lo, q.x)); q.vx = -q.vx; }
      }
      if (q.state !== 'ahead') continue;
      const R = this.catchR(q, p, inp.reach), dx = q.x - this.x, dy = q.y - this.y;
      if (dx * dx + dy * dy < R * R) { q.state = 'caught'; this.size += q.size; this.puffsCaught++; cues.push({ type: 'puff', size: q.size }); }
      else if (dy > R) { q.state = 'missed'; this.puffsMissed++; cues.push({ type: 'puffMissed' }); }
    }
    this.puffs = this.puffs.filter((q) => q.state === 'ahead' || q.done < 4);
    return cues;
  }

  /** Skip the warm-up: a ready-made cloud of `size` over the peaks (no vapor/cloudlets credited: the rider didn't make it). */
  preset(size: number): void { this.size = size; this.x = this.nx / 2; this.y = 13; }

  /** Hang over the peaks and rain. Returns the rain footprint for the water sim (cells). */
  rain(dt: number, inp: { steer: number; nudge: number; autopilot: boolean; flow: number }, p: SkyParams): { x: number; y: number; r: number } {
    this.t += dt;
    this.y = 13 + 5 * Math.sin(this.t / 9);
    this.steer(dt, inp.steer, inp.nudge, inp.autopilot ? this.nx / 2 + 14 * Math.sin(this.t / 20) : null, p);
    const amt = inp.flow * dt;
    this.rained += amt; this.rainX += amt * this.x;
    const r = Math.max(3, this.radius * 0.7);
    for (let i = Math.max(0, Math.floor(this.x - r)); i <= Math.min(this.nx - 1, Math.ceil(this.x + r)); i++) this.rainHist[i] += amt * Math.max(0, 1 - Math.abs(i - this.x) / r);
    this.size = Math.max(p.refSize * 0.3, this.size - amt * 0.15);
    return { x: this.x, y: this.y, r: Math.max(3, this.radius * 0.7) };
  }
}
