/**
 * Keeps the fixed-step sim locked to the music (pure). The shell calls update() every frame with the
 * player's program position, the sim's and the frame's length; the result multiplies the loop's time scale:
 *   in step → 1 ± up to `maxTrim` (a gentle proportional nudge),
 *   sim ahead (or audio stalled / paused) → 0 (hold),
 *   sim far behind → `catchUp` (fast-forward) until it is level with the music again.
 * A ride that stands still because its music does (before the first note, after a pause, when a stream ran dry) also
 * waits for the last bit, so it sets off when that music is heard. A ride that is moving never waits for it.
 */
const GAIN = 0.5, MAX_TRIM = 0.02, HOLD_AHEAD_S = 0.25, CATCH_UP_S = 0.5, CATCH_UP = 4, CAUGHT_UP_S = 0.05;
/** Longest wait for the last bit (less than HOLD_AHEAD_S); it only takes longer if the music's clock stands still. */
const LAST_BIT_S = 1;

export class ProgramSync {
  /** Last error (audio − sim), seconds; for the debug overlay. */
  errS = 0;
  trim = 1;
  private catchingUp = false;
  /** What is left of the wait at the end of a standstill (a new one of these starts with it); 0 once the ride moves. */
  private waitS = LAST_BIT_S;

  update(audioPosS: number | null, simPosS: number, playing: boolean, frameS = 1 / 60): number {
    if (!playing || audioPosS === null) { this.waitS = LAST_BIT_S; this.trim = 0; return 0; }
    const err = audioPosS - simPosS;
    this.errS = err;
    this.catchingUp = err > (this.catchingUp ? CAUGHT_UP_S : CATCH_UP_S);
    if (err < -HOLD_AHEAD_S) { this.trim = 0; return 0; }
    if (err <= 0 && this.waitS > 0) { this.waitS -= frameS; this.trim = 0; return 0; }
    this.waitS = 0;
    if (this.catchingUp) this.trim = frameS > 0 ? Math.min(CATCH_UP, err / frameS) : CATCH_UP; // the last frame stops at the music, however long it is
    else this.trim = 1 + Math.max(-MAX_TRIM, Math.min(MAX_TRIM, GAIN * err));
    return this.trim;
  }
}
