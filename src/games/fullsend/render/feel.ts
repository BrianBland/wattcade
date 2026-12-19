// Pure feel math for the Full Send renderer (no DOM): how hard a landing squashes the bike, and when to stay calm.

/** Landings softer than this (m/s) don't squash at all: crest skips and rollers stay crisp. */
export const SQUASH_MIN_IMPACT = 1.5;
/** The deepest squash (rider height as a fraction of resting height) a hard landing gives. */
export const SQUASH_FLOOR = 0.72;

/**
 * Rider height (1 = resting) at the instant of a landing with `impact` m/s of sink. The squash spring starts here and
 * bounces back through a small stretch. Bad landings compress a little more (the bike bottoms out).
 */
export function landSquash(impact: number, bad = false): number {
  if (!Number.isFinite(impact) || impact <= SQUASH_MIN_IMPACT) return 1;
  const depth = Math.min(1 - SQUASH_FLOOR, 0.05 + (impact - SQUASH_MIN_IMPACT) * 0.014 + (bad ? 0.06 : 0));
  return 1 - depth;
}

/** No shake, flashes, pulsing type or squash: the rider's "fewer flashes" pick, or reduced motion (profile or OS). */
export function calmMotion(reducedFlash: boolean, reducedMotion: boolean): boolean {
  return reducedFlash || reducedMotion;
}
