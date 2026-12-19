// RIPCORD v3 hero secondary motion (owner: Blade): the cape and the red spine chain as verlet ropes in world space, the
// hood's lag, the sword's inertia on the run, the halo's clicking spin and a small spark pool. Stateful but deterministic
// for a given frame sequence (fixed 120 Hz substeps, hash noise keyed on time). No DOM.
import type { HeroPose } from '../run/types';
import type { Skeleton } from './heroPose';

const STEP = 1 / 120;
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Deterministic hash noise in [0, 1). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class Rope {
  x: Float64Array;
  y: Float64Array;
  px: Float64Array;
  py: Float64Array;
  constructor(
    readonly n: number,
    readonly seg: number,
    readonly gravity: number,
    readonly drag: number,
  ) {
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.px = new Float64Array(n);
    this.py = new Float64Array(n);
  }
  /** Lay the rope straight from (x, y) along direction (dx, dy). */
  place(x: number, y: number, dx: number, dy: number) {
    for (let i = 0; i < this.n; i++) {
      this.x[i] = this.px[i] = x + dx * this.seg * i;
      this.y[i] = this.py[i] = y + dy * this.seg * i;
    }
  }
  step(ax: number, ay: number, dt: number, force: (i: number) => [number, number], lift: number) {
    this.x[0] = this.px[0] = ax;
    this.y[0] = this.py[0] = ay;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 1; i < this.n; i++) {
      const vx = (this.x[i] - this.px[i]) * damp,
        vy = (this.y[i] - this.py[i]) * damp;
      const [fx, fy] = force(i);
      this.px[i] = this.x[i];
      this.py[i] = this.y[i];
      this.x[i] += vx + fx * dt * dt;
      this.y[i] += vy + (this.gravity * (1 - lift) + fy) * dt * dt;
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < this.n; i++) {
        const dx = this.x[i] - this.x[i - 1],
          dy = this.y[i] - this.y[i - 1];
        const d = Math.hypot(dx, dy) || 1e-6;
        const k = (d - this.seg) / d;
        if (i === 1) {
          this.x[i] -= dx * k;
          this.y[i] -= dy * k;
        } else {
          this.x[i] -= dx * k * 0.5;
          this.y[i] -= dy * k * 0.5;
          this.x[i - 1] += dx * k * 0.5;
          this.y[i - 1] += dy * k * 0.5;
        }
      }
    }
  }
}

export type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: number };

/** World-space (x forward, y DOWN) secondary state for one hero. */
export class HeroSecondary {
  cape = new Rope(7, 0.115, 6.5, 3.2);
  capeIn = new Rope(6, 0.1, 7, 3.6);
  chain = new Rope(11, 0.052, 10, 1.6);
  hood = 0;
  hoodV = 0;
  sword = 0;
  swordV = 0;
  halo = 0;
  haloFrom = 0;
  haloAt = -1;
  nextClick = 0;
  /** Shown time: advances with the frame clock except in hitstop, so the halo and FX stand still in a freeze. */
  shown = 0;
  sparks: Spark[] = [];
  private acc = 0;
  private last = -1;
  private placed = false;
  private hipV = 0;
  private hipY = 0;
  private gripVX = 0;
  private gripVY = 0;
  private gripX = 0;
  private gripY = 0;
  private seq = 0;

  reset() {
    this.placed = false;
    this.last = -1;
    this.acc = 0;
    this.hood = this.hoodV = this.sword = this.swordV = 0;
    this.sparks = [];
  }

  /** World position (y down) of a rig-space point for this hero. */
  static world(hero: HeroPose, face: number, p: readonly [number, number]): [number, number] {
    return [hero.x + p[0] * face, -hero.y + p[1]];
  }

  /**
   * Advance to time `t`. `sk` is this frame's skeleton (rig space), `face` +1/-1, `billow` 0..1 lifts the cape,
   * `frozen` holds everything (hitstop). `strikeW` 0..1 hands the sword from inertia to the authored swing.
   */
  step(t: number, hero: HeroPose, sk: Skeleton, face: number, frozen: boolean, strikeW: number) {
    const capeA = HeroSecondary.world(hero, face, sk.capeRoot);
    const chainA = HeroSecondary.world(hero, face, sk.chainRoot);
    // Re-hang everything on a fresh start, a clock jump, or a teleport (respawn, a new room: the anchor jumps).
    const jumped = this.placed && Math.hypot(capeA[0] - this.cape.x[0], capeA[1] - this.cape.y[0]) > 2;
    if (!this.placed || jumped || this.last < 0 || t < this.last - 1e-6 || t - this.last > 0.5) {
      this.cape.place(capeA[0], capeA[1], -face * 0.8, 0.6);
      this.capeIn.place(capeA[0], capeA[1] + 0.03, -face * 0.7, 0.7);
      this.chain.place(chainA[0], chainA[1], -face * 0.5, 0.85);
      this.placed = true;
      this.last = t;
      this.halo = 0;
      this.haloAt = -1;
      this.nextClick = this.shown + 0.3;
      const g = HeroSecondary.world(hero, face, sk.grip);
      this.gripX = g[0];
      this.gripY = g[1];
      this.gripVX = this.gripVY = 0;
      this.hipY = -hero.y + sk.hip[1];
      this.hipV = 0;
      return;
    }
    const dt = Math.min(0.1, t - this.last);
    this.last = t;
    if (frozen || dt <= 0) return;
    this.shown += dt;
    // Accelerations that drive the springs (finite differences at frame rate).
    const hipY = -hero.y + sk.hip[1];
    const hipV = (hipY - this.hipY) / dt;
    const hipA = clamp((hipV - this.hipV) / dt, -400, 400);
    this.hipY = hipY;
    this.hipV = hipV;
    const g = HeroSecondary.world(hero, face, sk.grip);
    const gvx = (g[0] - this.gripX) / dt,
      gvy = (g[1] - this.gripY) / dt;
    const gax = clamp((gvx - this.gripVX) / dt, -600, 600),
      gay = clamp((gvy - this.gripVY) / dt, -600, 600);
    this.gripX = g[0];
    this.gripY = g[1];
    this.gripVX = gvx;
    this.gripVY = gvy;
    const speed = Math.min(1, Math.abs(hero.vx) / 10);
    const billow = sk.pose.billow;
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      const tt = t - this.acc;
      // Cloth flutters harder with speed; the flutter travels down the cape.
      const flutter = (i: number): [number, number] => {
        const w = Math.sin(tt * (11 + speed * 9) - i * 0.9) * (1.5 + 5 * speed) * (i / 7);
        return [0, w + (hash(Math.floor(tt * 30) + i) - 0.5) * 3 * speed];
      };
      this.cape.step(capeA[0], capeA[1], STEP, flutter, billow * 0.55);
      this.capeIn.step(capeA[0], capeA[1] + 0.03, STEP, (i) => flutter(i + 2), billow * 0.45);
      this.chain.step(chainA[0], chainA[1], STEP, (i) => [0, Math.sin(tt * 9 - i * 0.7) * 2 * speed], billow * 0.2);
      // The cape never swings through the body or the floor.
      for (const r of [this.cape, this.capeIn, this.chain]) {
        for (let i = 1; i < r.n; i++) {
          const lx = (r.x[i] - hero.x) * face;
          const lim = sk.hip[0] + 0.02;
          if (lx > lim && r.y[i] < -hero.y) r.x[i] = hero.x + lim * face;
          if (hero.grounded && r.y[i] > -hero.y - 0.01) r.y[i] = -hero.y - 0.01;
        }
      }
      // Hood: lags vertical jolts (lands, bounces) and settles.
      this.hoodV += (-180 * this.hood - 13 * this.hoodV - hipA * 0.03) * STEP;
      this.hood = clamp(this.hood + this.hoodV * STEP, -0.5, 0.5);
      // Sword inertia: the grip's acceleration across the blade swings the long rigid body (a rod about its handle).
      const perp = (-gax * Math.sin(sk.sword) + gay * Math.cos(sk.sword)) * face;
      this.swordV += (-55 * this.sword - 7 * this.swordV - perp * 0.9 * (1 - strikeW)) * STEP;
      this.sword = clamp(this.sword + this.swordV * STEP, -0.45, 0.45) * (1 - strikeW * 0.2);
    }
    // Halo: a ratchet click every so often (faster at speed), snapping 1/8 turn with a little overshoot.
    if (this.shown >= this.nextClick) {
      this.click(this.shown);
      this.nextClick = this.shown + 0.55 - 0.32 * speed;
    }
    // Sparks: integrate and cull.
    for (const s of this.sparks) {
      s.vy += 16 * dt;
      s.vx *= Math.exp(-2 * dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
    }
    if (this.sparks.length) this.sparks = this.sparks.filter((s) => s.life > 0);
  }
  click(t: number) {
    this.haloFrom = this.haloAngle(t);
    this.halo = Math.round(this.haloFrom / (TAU / 8)) * (TAU / 8) + TAU / 8;
    this.haloAt = t;
  }
  /** The halo's angle at shown time `t` (default: now). */
  haloAngle(t = this.shown) {
    if (this.haloAt < 0) return this.halo;
    const k = clamp((t - this.haloAt) / 0.1, 0, 1);
    const c = 2.2;
    const e = 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
    return this.haloFrom + (this.halo - this.haloFrom) * e;
  }
  /** Throw `n` sparks from a world point (y down) in a cone around `dir` (radians). */
  burst(x: number, y: number, n: number, dir: number, spread: number, speed: number, colour: number, life = 0.35) {
    if (this.sparks.length > 90) return;
    for (let i = 0; i < n; i++) {
      const h1 = hash(++this.seq * 1.37),
        h2 = hash(this.seq * 2.91 + 5),
        h3 = hash(this.seq * 0.73 + 9);
      const a = dir + (h1 - 0.5) * spread;
      const v = speed * (0.45 + h2 * 0.8);
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.5 + h3 * 0.7), max: life, c: colour });
    }
  }
}
