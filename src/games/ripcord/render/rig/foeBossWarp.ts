// RIPCORD v3 Bestiary: the Archbishop's motion maths, pure (no DOM): the leg clock from its world motion, the
// per-column leg warp (a tripod gait, the rear and the slump in one pass over the leg band) and the bell's cut-out.

/** Gait tuning: world units per leg cycle, the fastest cycle, and the shuffle in place when it barely moves. */
export const GAIT = { stride: 1.7, maxHz: 3.4, idleHz: 0.9 } as const;

/**
 * The boss's leg clock from its world x, fed once per frame with the show clock (which stops in hitstop, so the
 * legs hold on a freeze). Samples with no time step, a jump over 2 u or a gap over a quarter second are dropped (a
 * teleport, a new stage, a hitch), and the speed is clamped to 20 u/s.
 */
export class BossGait {
  /** Leg phase in cycles (runs backward while it backs away). */
  phase = 0;
  /** Smoothed world speed (u/s, signed). */
  vx = 0;
  private x = NaN;
  private clock = NaN;
  reset(): void {
    this.phase = 0;
    this.vx = 0;
    this.x = NaN;
    this.clock = NaN;
  }
  update(x: number, clock: number, facing: 1 | -1): number {
    const dt = clock - this.clock,
      dx = x - this.x;
    if (Number.isFinite(dt) && Number.isFinite(dx) && dt > 1e-4 && dt < 0.25 && Math.abs(dx) <= 2) {
      const v = Math.max(-20, Math.min(20, dx / dt));
      this.vx += (v - this.vx) * (1 - Math.exp(-10 * dt));
      // forward speed: positive toward where it faces; backing away runs the cycle backward, so the lifted feet
      // always step the way it is going
      const f = this.vx * facing;
      const hz = Math.max(GAIT.idleHz, Math.min(GAIT.maxHz, Math.abs(f) / GAIT.stride));
      this.phase += (f < 0 ? -hz : hz) * dt;
    }
    if (Number.isFinite(clock)) this.clock = clock;
    if (Number.isFinite(x)) this.x = x;
    return this.phase;
  }
}

/** The six legs' column centres (fractions of the sheet width), left to right; alternate legs share a phase (a
 *  tripod: 1, 3, 5 swing while 2, 4, 6 stand). */
export const LEG_X = [0.1, 0.25, 0.4, 0.62, 0.77, 0.92] as const;

export type LegPose = {
  /** Leg phase, cycles. */
  phase: number;
  /** Foot swing (px at the foot). */
  amp: number;
  /** Foot lift (px) on the swinging legs. */
  lift: number;
  /** Px the body sits below its rest (slump, a buckled knee, the toll's squash). */
  sink: number;
  /** Px the body rides above its rest at every column (rear lift, bob), plus `tilt` px more at the front edge
   *  (column 0) falling to 0 at the back (the rear tips the facade back on its hind legs). */
  rise: number;
  tilt: number;
  /** Px the feet tuck in under the body (slumped legs). */
  tuck: number;
};

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** Per-column gait values at column fraction `fx`: foot swing (px, + = toward +x) and lift (px). */
export function legAt(fx: number, p: LegPose): { dx: number; lift: number } {
  const th = p.phase * Math.PI * 2;
  // group A (legs 0, 2, 4) and group B (1, 3, 5) half a cycle apart; swinging feet move toward -x (the sheet faces
  // left) while they lift
  const aDx = -p.amp * Math.sin(th),
    aL = p.lift * Math.max(0, Math.cos(th));
  const bDx = -aDx,
    bL = p.lift * Math.max(0, -Math.cos(th));
  let j = 0;
  while (j < LEG_X.length - 2 && fx > (LEG_X[j] + LEG_X[j + 1]) / 2 + 0.04) j++;
  // blend across the midpoint between leg j and leg j+1 (8 % of the width), so the band never tears
  const mid = (LEG_X[j] + LEG_X[j + 1]) / 2;
  const w = smooth((fx - mid) / 0.08 + 0.5);
  const gj = j % 2,
    dxj = gj ? bDx : aDx,
    lj = gj ? bL : aL,
    dxk = gj ? aDx : bDx,
    lk = gj ? aL : bL;
  return { dx: dxj + (dxk - dxj) * w, lift: lj + (lk - lj) * w };
}

/**
 * Warp the leg band (rows split..split+legH of an RGBA sprite `src`, `W` wide) into `out` (`ow` × `oh`, the band
 * drawn `pad` px in from the left, its feet on the bottom row). Each column is stretched to reach the body above it
 * (rise, tilt, sink), its foot lifted and swung by the gait and tucked by the slump; nearest-neighbour, so the pixel
 * art stays crisp. Clears `out` first.
 */
export function legWarp(
  src: Uint8ClampedArray,
  W: number,
  split: number,
  legH: number,
  p: LegPose,
  out: Uint8ClampedArray,
  ow: number,
  oh: number,
  pad: number,
): void {
  out.fill(0);
  // 32-bit views: one move per pixel
  const s32 = new Uint32Array(src.buffer, src.byteOffset, src.byteLength >> 2),
    o32 = new Uint32Array(out.buffer, out.byteOffset, out.byteLength >> 2);
  for (let xo = 0; xo < ow; xo++) {
    const x = xo - pad;
    const fx = (x + 0.5) / W;
    const { dx, lift } = legAt(fx, p);
    // tuck: feet slide in toward the middle, smoothly across it
    const tuck = p.tuck * Math.max(-1, Math.min(1, (0.5 - fx) / 0.15));
    const sw = dx + tuck;
    const rise = p.rise + p.tilt * Math.max(0, Math.min(1, 1 - fx));
    // the column's height from the ground to the body's underside (+1 px overlap: no seam)
    const hx = legH - p.sink + rise + 1;
    const fl = Math.max(0, Math.min(lift, hx - 2));
    const span = hx - fl;
    for (let gy = Math.ceil(fl), top = Math.min(oh, Math.ceil(hx)); gy < top; gy++) {
      const q = (gy - fl) / span; // 0 at the foot, 1 at the hip
      const sy = legH - 1 - Math.min(legH - 1, Math.floor(q * legH));
      const sx = Math.round(x - sw * (1 - q) * (1 - q * 0.25)); // the foot swings most
      if (sx < 0 || sx >= W) continue;
      const v = s32[(split + sy) * W + sx];
      if (v) o32[(oh - 1 - gy) * ow + xo] = v;
    }
  }
}

/** The bell (and its clapper) inside its frame, as a polygon in fractions of the sheet (221 × 205 art px), and the
 *  crown it hangs from. */
export const BELL_POLY: ReadonlyArray<[number, number]> = [
  [178, 40],
  [192, 40],
  [195, 50],
  [196, 60],
  [203, 63],
  [206, 69],
  [204, 74],
  [191, 80],
  [180, 80],
  [171, 74],
  [170, 68],
  [174, 62],
  [175, 50],
].map(([x, y]) => [x / 221, y / 205] as [number, number]);
export const BELL_PIVOT: [number, number] = [185 / 221, 40 / 205];

/** Point in the bell polygon (fractions of the sheet). */
export function inBell(fx: number, fy: number): boolean {
  let inside = false;
  for (let i = 0, j = BELL_POLY.length - 1; i < BELL_POLY.length; j = i++) {
    const [xi, yi] = BELL_POLY[i],
      [xj, yj] = BELL_POLY[j];
    if (yi > fy !== yj > fy && fx < ((xj - xi) * (fy - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Bell swing (radians, + = its mouth toward +x) at cycle state: a lazy sway at rest, a widening swing through the
 *  telegraph, the clang on the toll (snapped back, ringing down). */
export function bellAngle(t: number, rear: number, toll: number): number {
  if (toll >= 0) return 0.34 * Math.exp(-5 * toll) * Math.cos(toll * 17);
  if (rear > 0) return (0.05 + rear * 0.36) * Math.sin(t * Math.PI * 2 * 2.1);
  return 0.05 * Math.sin(t * Math.PI * 2 * 0.55);
}
