/**
 * Keeps the fixed-step sim locked to the music (pure). The shell calls update() every frame with the
 * player's program position, the sim's and the frame's length; the result multiplies the loop's time scale:
 *   in step → 1 ± up to `maxTrim` (a gentle proportional nudge),
 *   sim ahead (or audio stalled / paused) → 0 (hold) until the music has reached it,
 *   sim far behind → `catchUp` (fast-forward) until it is level with the music again.
 */
const GAIN = 0.5, MAX_TRIM = 0.02, HOLD_AHEAD_S = 0.25, CATCH_UP = 4, CAUGHT_UP_S = 0.05;
/** Just above the longest frame the shell plays out in full (0.25 s): whatever a longer one leaves behind is made up at once. */
const CATCH_UP_S = 0.3;
/** Longest wait for music that is less than HOLD_AHEAD_S away; it only takes longer if its clock stands still. */
const LAST_BIT_S = 1;

export class ProgramSync {
  /** Last error (audio − sim), seconds; for the debug overlay. */
  errS = 0;
  /** Starts held, so a ride begins (or goes on after a pause: make a new one) when its music is heard. */
  trim = 0;
  private catchingUp = false;
  private waitedS = 0;

  update(audioPosS: number | null, simPosS: number, playing: boolean, frameS = 1 / 60): number {
    if (!playing || audioPosS === null) { this.trim = 0; return 0; }
    const err = audioPosS - simPosS;
    this.errS = err;
    this.catchingUp = err > (this.catchingUp ? CAUGHT_UP_S : CATCH_UP_S);
    const nearlyThere = this.trim === 0 && err <= 0 && err >= -HOLD_AHEAD_S;
    this.waitedS = nearlyThere ? this.waitedS + frameS : 0;
    if (err < -HOLD_AHEAD_S || (nearlyThere && this.waitedS <= LAST_BIT_S)) this.trim = 0;
    else if (this.catchingUp) this.trim = frameS > 0 ? Math.min(CATCH_UP, err / frameS) : CATCH_UP; // the last frame stops at the music, however long it is
    else this.trim = 1 + Math.max(-MAX_TRIM, Math.min(MAX_TRIM, GAIN * err));
    return this.trim;
  }
}
