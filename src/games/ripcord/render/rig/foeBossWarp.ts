// RIPCORD Bestiary: the boss's leg clock from its world motion, pure (no DOM). The War Temple strides on it and the
// elites waddle on it.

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
  /** The ground it has covered the way it faces (u; it falls while it backs away): what planted feet step to. */
  dist = 0;
  private x = NaN;
  private clock = NaN;
  reset(): void {
    this.phase = 0;
    this.vx = this.dist = 0;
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
      this.dist += dx * facing;
      const hz = Math.max(GAIT.idleHz, Math.min(GAIT.maxHz, Math.abs(f) / GAIT.stride));
      this.phase += (f < 0 ? -hz : hz) * dt;
    }
    if (Number.isFinite(clock)) this.clock = clock;
    if (Number.isFinite(x)) this.x = x;
    return this.phase;
  }
}
