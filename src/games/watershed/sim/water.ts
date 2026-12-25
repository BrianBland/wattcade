// Particle water + hydraulic erosion on the valley heightfield. Pure and deterministic (rng is injected).
//
// Each particle is a parcel of water (volume `vol`) moving in the plane. Every substep:
//  1. particles splat their volume into a depth grid `w` (bilinear),
//  2. each particle accelerates down the gradient of the free surface s = max(h, SEA) + pressure·w
//     (so water piles up, spreads and pools like a cheap shallow-water/SPH hybrid; a particle exerts no net force on itself),
//  3. friction (stronger in shallow water), move, wall bounce,
//  4. erosion/deposition: carrying capacity grows with speed, slope and volume; heavy parcels dig harder.
// Thermal slumping keeps carved banks from going vertical.

import { FLOOR, SEA, type Terrain } from './terrain';

export interface WaterParams {
  gravity: number;        // accel per unit surface slope
  pressure: number;       // how strongly water depth pushes water apart (spreading/pooling)
  friction: number;       // base drag (1/s)
  shallowDrag: number;    // extra drag in thin water: shallowDrag / (depth + 0.1)
  vmax: number;           // speed cap, cells/s
  capacity: number;       // sediment carried per (vol · speed · slope)
  erode: number;          // pickup rate (1/s) toward capacity
  deposit: number;        // drop rate (1/s) above capacity
  minSlope: number;       // capacity floor on flats, so slow water still carries a little
  massExp: number;        // erosion ∝ (vol / refVol)^massExp: heavy parcels dig harder
  maxAge: number;         // seconds before a parcel soaks in / evaporates
  seaDrift: number;       // offshore current in the sea (cells/s²)
  seaLife: number;        // seconds a parcel survives once it reaches the sea
  talus: number;          // max soil height difference between neighbours before it slumps
  talusRock: number;      // same for hard rock
  slump: number;          // fraction of the excess moved per thermal pass
  dragExp: number;        // drag ∝ (vol / refVol)^dragExp: light parcels run faster
  depositExp: number;     // deposit rate ∝ (vol / refVol)^depositExp: light parcels keep silt suspended
  bedrock: number;        // cut depth (below the starting surface) at which erosion fades to 10 %
  brush: number;          // erosion/deposition brush radius, cells
}

export const DEFAULT_WATER: WaterParams = {
  gravity: 22, pressure: 1.2, friction: 0.5, shallowDrag: 0.25, vmax: 12,
  capacity: 0.9, erode: 0.2, deposit: 0.6, minSlope: 0.02, massExp: 1.4,
  maxAge: 75, seaDrift: 1.2, seaLife: 10, talus: 1.1, talusRock: 2.6, slump: 0.3,
  dragExp: 0.6, depositExp: 1.2, bedrock: 9, brush: 1.6,
};

/** Water emitted this step by the rider. */
export interface Emit {
  flow: number;       // volume per second
  dropVol: number;    // volume per parcel (big = heavy, slow, carving; small = light, fast, spraying)
  speed: number;      // initial downstream speed, cells/s
  sourceX: number;    // across-valley position of the spring
  spread: number;     // spawn spread across the valley, cells
  erodeMul: number;   // multiplier on erosion (cadence-in-band bonus)
  /** Rain: spawn parcels at rest anywhere in this disc (cells) instead of at the spring. */
  area?: { x: number; y: number; r: number; w?: number; h?: number };   // disc of radius r, or a w × h rectangle
  /** Several springs: each parcel picks one by share (sourceX is ignored when present). */
  sources?: Array<{ x: number; share: number }>;
  /**
   * The rider's current: water within `r` rows of row `y` (and `reach` cells across) is pulled across the valley
   * toward column `x` with accel `k`·dx, capped at `max` (cells/s²), fading with distance in rows; `push` (cells/s²,
   * signed across the valley) bends it along the current's heading.
   */
  pull?: { x: number; y: number; r: number; reach: number; k: number; max: number; push?: number };
}

const REF_VOL = 0.35;

interface WaterStats { eroded: number; deposited: number; toSea: number; spawned: number; dropped: number }

/**
 * Math.hypot of two finite numbers, bit for bit (it scales by the larger one too), without the call's overhead. No branch
 * on the signs or on which is larger: for a parcel of water those are coin flips, and guessing wrong costs more than the sum.
 */
export function hyp(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b);
  const m = Math.max(a, b);
  if (m === 0) return 0;
  const k = Math.min(a, b) / m;
  return Math.sqrt(1 + k * k) * m;
}

export class Water {
  readonly max: number;
  n = 0;
  readonly x: Float32Array; readonly y: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array;
  readonly vol: Float32Array; readonly sed: Float32Array; readonly age: Float32Array;
  /** Per-parcel size factors (vol/REF_VOL)^exp, cached at spawn: drag, deposit, dig. */
  private kDrag: Float32Array; private kDep: Float32Array; private kDig: Float32Array;
  private bk = new Int32Array(64); private bw = new Float32Array(64);
  /** Water depth per cell from the last splat. */
  readonly w: Float32Array;
  private gx: Float32Array; private gy: Float32Array; private s: Float32Array;
  /** Columns of each row that hold parcels, and the columns whose gradient is up to date (see gradients). */
  private lo: Int32Array; private hi: Int32Array; private gLo: Int32Array; private gHi: Int32Array;
  private spawnAcc = 0;
  private pull: Emit['pull'] | null = null;
  private thermalAcc = 0;
  stats: WaterStats = { eroded: 0, deposited: 0, toSea: 0, spawned: 0, dropped: 0 };
  /** Bumped whenever terrain heights change (renderers re-upload on change). */
  version = 0;

  constructor(readonly t: Terrain, private rng: () => number, max = 3000) {
    this.max = max;
    const f = () => new Float32Array(max);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f(); this.vol = f(); this.sed = f(); this.age = f();
    this.kDrag = f(); this.kDep = f(); this.kDig = f();
    const cells = t.nx * t.ny;
    this.w = new Float32Array(cells); this.gx = new Float32Array(cells); this.gy = new Float32Array(cells); this.s = new Float32Array(cells);
    this.lo = new Int32Array(t.ny); this.hi = new Int32Array(t.ny); this.gLo = new Int32Array(t.ny); this.gHi = new Int32Array(t.ny);
  }

  step(dt: number, emit: Emit, p: WaterParams): void {
    this.spawn(dt, emit, p);
    const substeps = 2, h = dt / substeps;
    this.pull = emit.pull ?? null;
    for (let k = 0; k < substeps; k++) this.substep(h, emit.erodeMul, p);
    this.thermalAcc += dt;
    if (this.thermalAcc >= 0.2) { this.thermal(p); this.thermalAcc = 0; }
    this.version++;
  }

  private spawn(dt: number, e: Emit, p: WaterParams): void {
    if (e.flow <= 0 || e.dropVol <= 0) return;
    // near the particle cap, emit bigger parcels instead of dropping water
    const fill = this.n / this.max;
    const vol = e.dropVol * (1 + 3 * Math.max(0, (fill - 0.8) / 0.2));
    this.spawnAcc += (e.flow * dt) / vol;
    const { nx } = this.t;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.n >= this.max) { this.stats.dropped++; continue; }
      const i = this.n++;
      const r1 = this.rng(), r2 = this.rng(), r3 = this.rng();
      if (e.area) {
        const ar = e.area;
        const ox = ar.w ? (r1 - 0.5) * ar.w : Math.cos(r1 * Math.PI * 2) * Math.sqrt(r2) * ar.r;
        const oy = ar.h ? (r2 - 0.5) * ar.h : Math.sin(r1 * Math.PI * 2) * Math.sqrt(r2) * ar.r;
        this.x[i] = Math.min(nx - 2, Math.max(1, ar.x + ox));
        this.y[i] = Math.min(this.t.ny - 2, Math.max(1, ar.y + oy));
        this.vx[i] = 0; this.vy[i] = (r3 - 0.5) * 0.5;
      } else {
        let sx = e.sourceX;
        if (e.sources && e.sources.length > 1) {
          let pick = this.rng(), k = 0;
          while (k < e.sources.length - 1 && pick > e.sources[k].share) { pick -= e.sources[k].share; k++; }
          sx = e.sources[k].x;
        } else if (e.sources?.length) sx = e.sources[0].x;
        this.x[i] = Math.min(nx - 2, Math.max(1, sx + (r1 - 0.5) * 2 * e.spread));
        this.y[i] = 1 + r2 * 2;
        this.vx[i] = (r3 - 0.5) * e.speed * 0.6;
        this.vy[i] = e.speed;
      }
      this.vol[i] = vol; this.sed[i] = 0; this.age[i] = 0;
      const rel = vol / REF_VOL;
      this.kDrag[i] = Math.pow(rel, p.dragExp); this.kDep[i] = Math.pow(rel, p.depositExp); this.kDig[i] = Math.pow(rel, p.massExp);
      this.stats.spawned++;
    }
  }

  /** Bilinear splat of every parcel into the depth grid; also notes which columns of each row hold water. */
  private splat(): void {
    const { nx, ny } = this.t, { w, x: px, y: py, vol, lo, hi, n } = this;
    w.fill(0); lo.fill(nx); hi.fill(-1);
    for (let p = 0; p < n; p++) {
      const x = Math.min(nx - 1.001, Math.max(0, px[p])), y = Math.min(ny - 1.001, Math.max(0, py[p]));
      const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * nx + i, v = vol[p];
      w[k] += v * (1 - fx) * (1 - fy); w[k + 1] += v * fx * (1 - fy);
      w[k + nx] += v * (1 - fx) * fy; w[k + nx + 1] += v * fx * fy;
      if (i < lo[j]) lo[j] = i;
      if (i > hi[j]) hi[j] = i;
    }
  }

  /**
   * Free-surface gradient, only where a parcel can read it this substep: the cells around the parcels, plus `reach`
   * (the furthest a parcel moves in one substep, in whole cells). Every other cell of gx/gy is stale.
   */
  private gradients(pressure: number, reach: number): void {
    const { nx, ny, h } = this.t, { w, s, gx, gy, lo, hi, gLo, gHi } = this, sea = SEA;   // (a local: vitest turns imports into getters)
    for (let r = 0; r < ny; r++) {
      let a = nx, b = -1;
      for (let j = Math.max(0, r - 1 - reach), e = Math.min(ny - 1, r + reach); j <= e; j++) { if (lo[j] < a) a = lo[j]; if (hi[j] > b) b = hi[j]; }
      gLo[r] = b < 0 ? nx : Math.max(0, a - reach); gHi[r] = b < 0 ? -1 : Math.min(nx - 1, b + 1 + reach);
    }
    for (let r = 0; r < ny; r++) {
      const up = r > 0 ? r - 1 : r, dn = r < ny - 1 ? r + 1 : r;
      const a = Math.min(gLo[r] - 1, gLo[up], gLo[dn]), b = Math.max(gHi[r] + 1, gHi[up], gHi[dn]);
      for (let k = r * nx + Math.max(0, a), e = r * nx + Math.min(nx - 1, b); k <= e; k++) { const g = h[k]; s[k] = (g > sea ? g : sea) + pressure * w[k]; }
    }
    for (let j = 0; j < ny; j++) {
      const a = gLo[j], b = gHi[j];
      if (b < a) continue;
      const row = j * nx, up = j > 0 ? -nx : 0, dn = j < ny - 1 ? nx : 0, ky = up && dn ? 0.5 : 1;
      for (let k = row + Math.max(1, a), e = row + Math.min(nx - 2, b); k <= e; k++) { gx[k] = (s[k + 1] - s[k - 1]) * 0.5; gy[k] = (s[k + dn] - s[k + up]) * ky; }
      if (a === 0) { gx[row] = s[row + 1] - s[row]; gy[row] = (s[row + dn] - s[row + up]) * ky; }
      if (b === nx - 1) { const k = row + b; gx[k] = s[k] - s[k - 1]; gy[k] = (s[k + dn] - s[k + up]) * ky; }
    }
  }

  // The hot loop of every ride (thousands of parcels, 60 times a second). Bilinear lookups are written out (one cell
  // and one pair of weights serve every field) and `hyp` stands in for Math.hypot; both give the exact same bits as
  // sample() and Math.hypot, so rides replay identically (test/kernel.test.ts holds a golden).
  private substep(dt: number, erodeMul: number, p: WaterParams): void {
    this.splat();
    if (!this.n) return;
    this.gradients(p.pressure, Math.ceil(p.vmax * dt));
    const { nx, ny, h: hgt, h0, hard: rock } = this.t, { gx, gy, w, x: X, y: Y, vx: VX, vy: VY, vol: VOL, sed: SED, age: AGE, kDrag, kDep, kDig, stats } = this;
    const { gravity, friction, shallowDrag, vmax, capacity, erode, deposit, minSlope, maxAge, seaDrift, bedrock, brush } = p;
    const pl = this.pull, push = pl?.push ?? 0, seaAge = maxAge - p.seaLife, xMax = nx - 1.5, yMax = ny - 1.5, sea = SEA, floor = FLOOR;
    // parcels stay in [0.5, n - 1.5] on both axes, so every lookup below is inside the grid
    for (let q = 0; q < this.n; q++) {
      let x = X[q], y = Y[q], vx = VX[q], vy = VY[q];
      let i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * nx + i, k2 = k + nx;
      let a = gx[k], b = gx[k + 1], c = gx[k2], d = gx[k2 + 1];
      const ax = -gravity * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy);
      a = gy[k]; b = gy[k + 1]; c = gy[k2]; d = gy[k2 + 1];
      const ay = -gravity * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy);
      a = hgt[k]; b = hgt[k + 1]; c = hgt[k2]; d = hgt[k2 + 1];
      const ground = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
      a = w[k]; b = w[k + 1]; c = w[k2]; d = w[k2 + 1];
      const water = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
      const inSea = ground < sea, depth = inSea ? sea - ground + water : water;
      let px = 0;
      if (pl && !inSea) {
        const near = 1 - Math.abs(y - pl.y) / pl.r, dx = pl.x - x;
        if (near > 0 && Math.abs(dx) < pl.reach) px = (Math.max(-pl.max, Math.min(pl.max, pl.k * dx)) + push) * near;
      }
      vx += (ax + px) * dt; vy += ay * dt + (inSea ? seaDrift * dt : 0);
      const drag = (friction + shallowDrag / (depth + 0.1) + (inSea ? 0.6 : 0)) * kDrag[q];
      const damp = 1 / (1 + drag * dt);
      vx *= damp; vy *= damp;
      let sp = hyp(vx, vy);
      if (sp > vmax) { const c = vmax / sp; vx *= c; vy *= c; sp = vmax; }
      x += vx * dt; y += vy * dt;
      if (x < 0.5) { x = 0.5; vx = Math.abs(vx) * 0.3; }
      else if (x > xMax) { x = xMax; vx = -Math.abs(vx) * 0.3; }
      if (y < 0.5) { y = 0.5; vy = Math.abs(vy) * 0.3; }
      AGE[q] += dt;
      if (inSea && AGE[q] < seaAge) AGE[q] = seaAge;
      if (y > yMax) { stats.toSea += SED[q]; this.kill(q--); continue; }
      if (AGE[q] > maxAge) { this.drop(x, y, SED[q], brush); this.kill(q--); continue; }
      X[q] = x; Y[q] = y; VX[q] = vx; VY[q] = vy;

      // erosion / deposition at the new position
      i = x | 0; j = y | 0; fx = x - i; fy = y - j; k = j * nx + i; k2 = k + nx;
      a = gx[k]; b = gx[k + 1]; c = gx[k2]; d = gx[k2 + 1];
      const sx = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
      a = gy[k]; b = gy[k + 1]; c = gy[k2]; d = gy[k2 + 1];
      const slope = hyp(sx, a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy);
      const cap = capacity * VOL[q] * sp * (slope > minSlope ? slope : minSlope);
      const sed = SED[q];
      if (sed > cap) {
        const m = Math.min(sed, (sed - cap) * deposit * kDep[q] * dt);
        SED[q] = sed - m; this.drop(x, y, m, brush);
      } else if (!inSea) {
        const hard = rock[k] * Math.max(0.1, 1 - (h0[k] - hgt[k]) / bedrock);
        const e = Math.min((cap - sed) * erode * dt * hard * kDig[q] * erodeMul, 0.05, Math.max(0, ground - floor));
        if (e > 0) { this.dig(x, y, e, brush); SED[q] = sed + e; }
      }
    }
  }

  /** Remove particle q (swap with the last). */
  private kill(q: number): void {
    const l = --this.n;
    if (q === l) return;
    this.x[q] = this.x[l]; this.y[q] = this.y[l]; this.vx[q] = this.vx[l]; this.vy[q] = this.vy[l];
    this.vol[q] = this.vol[l]; this.sed[q] = this.sed[l]; this.age[q] = this.age[l];
    this.kDrag[q] = this.kDrag[l]; this.kDep[q] = this.kDep[l]; this.kDig[q] = this.kDig[l];
  }

  /** Add `amt` (negative = remove) spread over a round brush of radius r around (x, y): weight r − distance, 0 outside. */
  private addAt(x: number, y: number, amt: number, r: number): void {
    const { nx, ny, h } = this.t, x0 = Math.ceil(x - r), y0 = Math.ceil(y - r);
    if (r > 2 || x0 < 0 || y0 < 0 || x0 > nx - 4 || y0 > ny - 4) { this.addWide(x, y, amt, r); return; }
    // Up to radius 2 the brush fits in 4 × 4 cells, and mostly in 3 of the 4 columns and rows (at 1.6, four times in
    // five): the last ones are skipped when they lie outside. Every other cell is weighed, without a branch per cell (this
    // runs for every parcel every substep, and those branches are coin flips); same order and rounding as addWide, so same bits.
    const xa = x0 - x, xb = x0 + 1 - x, xc = x0 + 2 - x, xd = x0 + 3 - x, a2 = xa * xa, b2 = xb * xb, c2 = xc * xc, d2 = xd * xd;
    const bw = this.bw, wide = xd < r, rows = y0 + 3 - y < r ? 4 : 3;
    let sum = 0;
    for (let j = 0; j < rows; j++) {
      const dy = y0 + j - y, dy2 = dy * dy, m = j * 4;
      const a = Math.max(0, r - Math.sqrt(a2 + dy2)), b = Math.max(0, r - Math.sqrt(b2 + dy2)), c = Math.max(0, r - Math.sqrt(c2 + dy2));
      sum += a; sum += b; sum += c;
      bw[m] = a; bw[m + 1] = b; bw[m + 2] = c;
      if (wide) { const d = Math.max(0, r - Math.sqrt(d2 + dy2)); sum += d; bw[m + 3] = d; }
    }
    if (sum <= 0) return;
    const f = amt / sum;
    for (let m = 0, k = y0 * nx + x0; m < rows * 4; m += 4, k += nx) {
      h[k] += bw[m] * f; h[k + 1] += bw[m + 1] * f; h[k + 2] += bw[m + 2] * f;
      if (wide) h[k + 3] += bw[m + 3] * f;
    }
  }
  /** addAt for any radius (up to 3 cells) and at the grid's edges. */
  private addWide(x: number, y: number, amt: number, r: number): void {
    const { nx, ny, h } = this.t, bk = this.bk, bw = this.bw;
    const R = Math.min(3, Math.ceil(r)), ci = Math.round(x), cj = Math.round(y), r2 = r * r;
    let n = 0, sum = 0;
    for (let j = Math.max(0, cj - R), j1 = Math.min(ny - 1, cj + R); j <= j1; j++) {
      const ddy = j - y;
      for (let i = Math.max(0, ci - R), i1 = Math.min(nx - 1, ci + R); i <= i1; i++) {
        const ddx = i - x, d2 = ddx * ddx + ddy * ddy;
        if (d2 >= r2) continue;
        const wgt = r - Math.sqrt(d2);
        bk[n] = j * nx + i; bw[n++] = wgt; sum += wgt;
      }
    }
    if (sum <= 0) return;
    const k = amt / sum;
    for (let m = 0; m < n; m++) h[bk[m]] += bw[m] * k;
  }
  private drop(x: number, y: number, amt: number, r: number): void { if (amt > 0) { this.addAt(x, y, amt, r); this.stats.deposited += amt; } }
  private dig(x: number, y: number, amt: number, r: number): void { this.addAt(x, y, -amt, r); this.stats.eroded += amt; }

  /** Thermal erosion: move material down any neighbour step steeper than the talus angle. */
  private thermal(p: WaterParams): number {
    const { nx, ny, h, hard } = this.t, { talus, talusRock, slump } = p;
    let moved = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      for (let side = 0; side < 2; side++) {   // the neighbour across, then the one down the valley
        if (side ? j === ny - 1 : i === nx - 1) continue;
        const o = side ? k + nx : k + 1, d = h[k] - h[o], ad = d < 0 ? -d : d;
        if (ad <= talus && ad <= talusRock) continue;   // under both talus angles: nothing to look up
        const top = d > 0 ? k : o, low = d > 0 ? o : k;
        const tal = talusRock + (talus - talusRock) * Math.min(1, hard[top]);
        if (ad <= tal) continue;
        const m = slump * (ad - tal) * 0.5;
        h[top] -= m; h[low] += m; moved += m;
      }
    }
    return moved;
  }

  /** Let freshly generated terrain slump to its talus angles, then make that the starting surface. */
  settle(p: WaterParams): void {
    for (let i = 0; i < 600 && this.thermal(p) > 1e-3; i++);
    this.t.h0.set(this.t.h);
  }

  suspended(): number { let s = 0; for (let q = 0; q < this.n; q++) s += this.sed[q]; return s; }
}
