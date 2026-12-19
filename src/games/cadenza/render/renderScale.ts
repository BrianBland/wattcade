// Adaptive render scale for the lean post chain (pure, unit-tested): drop pixels when frames run slow, win them back
// slowly once there is headroom. Frame times come from the renderer's own clock (a rAF-paced frame never reads faster
// than the display, so "headroom" means holding full rate for a long while).

export interface ScaleState { scale: number; ema: number; slowS: number; fastS: number; coolS: number }
export const SLOW_FRAME_S = 1 / 48, FAST_FRAME_S = 1 / 57, MIN_SCALE = 0.5;

export function initialScale(max: number): ScaleState { return { scale: max, ema: 1 / 60, slowS: 0, fastS: 0, coolS: 2 }; }

/** One frame of `dt` seconds with the ceiling `max` (the `renderScale` tunable capped at the device pixel ratio). */
export function advanceScale(st: ScaleState, dt: number, max: number): ScaleState {
  const step = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  const ema = st.ema + (step - st.ema) * (1 - Math.exp(-step / 0.5));
  let { scale, slowS, fastS, coolS } = st;
  coolS = Math.max(0, coolS - step);
  if (scale > max) scale = max;
  slowS = ema > SLOW_FRAME_S ? slowS + step : 0;
  fastS = ema < FAST_FRAME_S ? fastS + step : 0;
  if (coolS <= 0 && slowS > 1.5 && scale > MIN_SCALE) { scale = Math.max(MIN_SCALE, scale * 0.85); slowS = 0; fastS = 0; coolS = 2; }
  else if (coolS <= 0 && fastS > 10 && scale < max) { scale = Math.min(max, scale * 1.08); fastS = 0; coolS = 4; }
  return { scale, ema, slowS, fastS, coolS };
}
