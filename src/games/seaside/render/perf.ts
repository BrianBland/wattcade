// Automatic chunky-pixel fallback: watches real frame times and steps the render resolution down (native → ½ → ⅓)
// when the frame rate stays under `MIN_FPS`, and back up only after a long stretch well above it. Pure (no DOM).
/** fps to step down under, fps that counts as comfortably fast, seconds under / over them before a step, and the seconds
 *  ignored at the start (shader compiles, first tiles) and after each change. */
const MIN_FPS = 40, UP_FPS = 57, DOWN_AFTER_S = 2.5, UP_AFTER_S = 30, SETTLE_S = 3, MAX_LEVEL = 2;

export class PerfGovernor {
  /** Smoothed frames per second. */ fps = 60;
  private settle = SETTLE_S; private below = 0; private above = 0;
  /** After stepping back up and immediately down again, stay down (no oscillation). */ private locked = false;
  private lastUp = -Infinity; private t = 0;

  constructor(public level = 0) {}

  /** Feed one frame's real duration (s). Returns true when the level changed. */
  sample(dt: number): boolean {
    if (!(dt > 0) || dt > 0.5) return false; // hidden tab, breakpoints
    this.t += dt;
    this.fps += (1 / dt - this.fps) * Math.min(1, dt / 0.75); // ~0.75 s time constant
    if (this.settle > 0) { this.settle -= dt; return false; }
    this.below = this.fps < MIN_FPS ? this.below + dt : 0;
    this.above = this.fps > UP_FPS ? this.above + dt : 0;
    if (this.below >= DOWN_AFTER_S && this.level < MAX_LEVEL) {
      if (this.t - this.lastUp < 15) this.locked = true;
      return this.change(this.level + 1);
    }
    if (!this.locked && this.above >= UP_AFTER_S && this.level > 0) { this.lastUp = this.t; return this.change(this.level - 1); }
    return false;
  }

  private change(level: number): boolean {
    this.level = level; this.below = this.above = 0; this.settle = SETTLE_S;
    return true;
  }
}

export type PixelSetting = 'auto' | 'on' | 'off';
/** The chunky-pixel user setting, from the game save (`profile.gameData.seaside.pixelLook`), default auto. */
export function pixelSetting(save: unknown): PixelSetting {
  const v = (save as { pixelLook?: unknown } | null | undefined)?.pixelLook;
  return v === 'on' || v === 'off' ? v : 'auto';
}
