// Tightrope (balance mode) pose: pure numbers shared by the wire (models.ts), the rider (renderer.ts) and the camera, so
// the bike rides ON the wire and the waiter's platter is held up clear of the rider's head. No three.js here.

/** Wire height at the end towers (conveyor-rig space, same as world y). */
export const TIGHTROPE_END_Y = 1.46;
export const TIGHTROPE_WIRE_R = 0.065;
/** Rider rig: tyre bottom above the rig root (body 0.56 + axle 0.24 − tyre 0.355; `test/models.test.ts` measures it). */
export const RIDER_WHEEL_BOTTOM = 0.445;
/** Rider rig: top of the waiter's bowler hat above the rig root (measured the same way). */
export const RIDER_HAT_TOP = 2.83;
/** Platter pivot: in front of the rider (+x, the way the bike faces) and this far above the rig root. */
export const PLATTER_X = 1.3;
export const PLATTER_ABOVE_ROOT = 3.4;
/** The waiter's right shoulder relative to the rider rig root (conveyor-rig axes: +x forward, +z toward the camera). */
export const WAITER_SHOULDER = { x: 0.28, y: 1.84, z: 0.34 } as const;
/** Platter lean per unit of sim balanceTilt (radians), plus the most jiggle added on top. */
export const PLATTER_LEAN = 0.56;
export const PLATTER_JIGGLE_MAX = 0.08;

/** Wire height under the wheels: it dips a little with each pedal stroke. */
export function tightropeSagY(crankAngle: number): number {
  return 1.34 - Math.abs(Math.sin(crankAngle * 2)) * 0.06;
}

/** Rider rig root height that puts both tyres on top of the wire. */
export function tightropeRiderY(crankAngle: number): number {
  return tightropeSagY(crankAngle) + TIGHTROPE_WIRE_R - RIDER_WHEEL_BOTTOM;
}

/** Platter pivot height (it rides with the rider, so the wire bob carries it too). */
export function tightropePlatterY(crankAngle: number): number {
  return tightropeRiderY(crankAngle) + PLATTER_ABOVE_ROOT;
}

/** Top of the stacked courses (for the camera), with `stack` plates on the tray. */
export function tightropeStackTop(stack: number): number {
  return tightropeRiderY(0) + PLATTER_ABOVE_ROOT + 0.15 + Math.max(1, stack) * 0.32;
}
