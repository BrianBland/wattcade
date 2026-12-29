/**
 * Keeps the fixed-step sim locked to the music (pure). The shell calls update() every frame with the
 * player's program position and the sim's; the result multiplies the loop's time scale:
 *   in step → 1 ± up to `maxTrim` (a gentle proportional nudge),
 *   sim ahead (or audio stalled / paused) → 0 (hold),
 *   sim far behind → `catchUp` (fast-forward) until it is level with the music again.
 */
const GAIN = 0.5, MAX_TRIM = 0.02, HOLD_AHEAD_S = 0.25, CATCH_UP_S = 0.5, CATCH_UP = 4, CAUGHT_UP_S = 0.05;
/** The longest frame the shell's loop plays out. */
const MAX_FRAME_S = 0.25;

export class ProgramSync {
  /** Last error (audio − sim), seconds; for the debug overlay. */
  errS = 0;
  trim = 1;
  private catchingUp = false;
  private lastAudioS = 0;

  update(audioPosS: number | null, simPosS: number, playing: boolean): number {
    if (!playing || audioPosS === null) { this.trim = 0; return 0; }
    const err = audioPosS - simPosS, frameS = Math.min(MAX_FRAME_S, audioPosS - this.lastAudioS);
    this.errS = err; this.lastAudioS = audioPosS;
    this.catchingUp = err > (this.catchingUp ? CAUGHT_UP_S : CATCH_UP_S);
    if (err < -HOLD_AHEAD_S) this.trim = 0;
    else if (this.catchingUp) this.trim = frameS > 0 ? Math.min(CATCH_UP, err / frameS) : CATCH_UP; // the last frame stops at the music, however long it is
    else this.trim = 1 + Math.max(-MAX_TRIM, Math.min(MAX_TRIM, GAIN * err));
    return this.trim;
  }
}
