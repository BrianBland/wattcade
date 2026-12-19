// Adaptive render scale for the lean post chain (pure, unit-tested): drop pixels when frames run slow, win them back
// slowly once there is headroom. Frame times come from the renderer's own clock (a rAF-paced frame never reads faster
// than the display, so "headroom" means holding full rate for a long while).

export interface ScaleState { scale: number; ema: number; slowS: number; fastS: number; coolS: number; /** Climbs that ran slow again within PROBE_S: each doubles the wait before the next climb. */ fails: number; sinceClimbS: number }
/** Slow: the frame-time average says about one frame in eight misses a 60 Hz vsync (rAF quantises to 16.7 / 33.3 ms). */
export const SLOW_FRAME_S = 1 / 53, FAST_FRAME_S = 1 / 57, MIN_SCALE = 0.5;
/** Fast this long before climbing (doubling per failed climb, so a device that can't hold the higher scale stops trying). */
const CLIMB_S = 10, CLIMB_MAX_S = 160, PROBE_S = 15;

export function initialScale(max: number): ScaleState { return { scale: max, ema: 1 / 60, slowS: 0, fastS: 0, coolS: 2, fails: 0, sinceClimbS: Infinity }; }

/** One frame of `dt` seconds with the ceiling `max` (the `renderScale` tunable capped at the device pixel ratio). */
export function advanceScale(st: ScaleState, dt: number, max: number): ScaleState {
  const step = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  const ema = st.ema + (step - st.ema) * (1 - Math.exp(-step / 0.5));
  let { scale, slowS, fastS, coolS, fails, sinceClimbS } = st;
  sinceClimbS += step;
  coolS = Math.max(0, coolS - step);
  if (scale > max) scale = max;
  slowS = ema > SLOW_FRAME_S ? slowS + step : 0;
  fastS = ema < FAST_FRAME_S ? fastS + step : 0;
  if (coolS <= 0 && slowS > 1.5 && scale > MIN_SCALE) { scale = Math.max(MIN_SCALE, scale * 0.85); slowS = 0; fastS = 0; coolS = 2; if (sinceClimbS < PROBE_S) fails++; }
  else if (coolS <= 0 && fastS > Math.min(CLIMB_MAX_S, CLIMB_S * 2 ** fails) && scale < max) { scale = Math.min(max, scale * 1.08); fastS = 0; coolS = 4; sinceClimbS = 0; }
  return { scale, ema, slowS, fastS, coolS, fails, sinceClimbS };
}
