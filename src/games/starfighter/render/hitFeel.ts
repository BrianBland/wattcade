/**
 * Pure hit-reaction math for Sprocket Squadron's renderer (no Three.js or DOM, so it is unit tested directly).
 * Everything scales with `motion` (`motionScale(profile)`): at 0 nothing swells, flashes or squashes.
 */
/** How long an enemy's hit reaction lasts, in sim seconds. */
export const HIT_POP_S = 0.16;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 1 at the moment of the hit, easing out to 0 at `HIT_POP_S` (0 before the hit and for bad input). */
export function hitPulse(age: number): number {
  if (!(age >= 0) || age >= HIT_POP_S) return 0;
  const u = 1 - age / HIT_POP_S;
  return u * u;
}
/** Scale multiplier for an enemy that was just hit: a quick swell that settles back to exactly 1. */
export function hitPopScale(age: number, motion: number): number {
  return 1 + 0.16 * hitPulse(age) * clamp01(motion);
}
/** Extra brightness for an enemy's running lights while it is being hit (0 at rest). */
export function hitFlash(age: number, motion: number): number {
  return 1.6 * hitPulse(age) * clamp01(motion);
}
/**
 * Downward kick for the player craft's squash spring when the shield takes `lost` points (0 for a graze-sized
 * loss or under reduced motion). Bounded, so a huge hit never folds the ship flat.
 */
export function hurtKick(lost: number, motion: number): number {
  if (!(lost > 0.5)) return 0;
  return -(2.2 + 2.6 * clamp01(lost / 30)) * clamp01(motion);
}
