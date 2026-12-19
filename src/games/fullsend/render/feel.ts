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
  const depth = Math.min(1 - SQUASH_FLOOR, 0.05 + (impact - SQUASH_MIN_IMPACT) * 0.007 + (bad ? 0.06 : 0));
  return 1 - depth;
}

/** No shake, flashes, pulsing type or squash: the rider's "fewer flashes" pick, or reduced motion (profile or OS). */
export function calmMotion(reducedFlash: boolean, reducedMotion: boolean): boolean {
  return reducedFlash || reducedMotion;
}

/** How long a call-out's pop-in lasts (s) and how much bigger it starts. */
export const CALL_POP_S = 0.18, CALL_POP_GAIN = 0.4;

/** Type scale for a call-out `age` seconds old: it lands big and settles to 1 (ease-out), so the grade catches the eye. */
export function callPop(age: number): number {
  if (!Number.isFinite(age) || age < 0 || age >= CALL_POP_S) return 1;
  const k = 1 - age / CALL_POP_S;
  return 1 + CALL_POP_GAIN * k * k;
}

/** Screen shake: the biggest jolt (buffer px, at full trauma), how fast trauma drains (/s), and the impact hold (s). */
export const SHAKE_MAX = 10, TRAUMA_DECAY = 1.6, HITSTOP_S = 0.05;

/** Trauma (0..1) that shakes the screen by `amp` buffer px: shake = SHAKE_MAX * trauma², so small jolts stay subtle. */
export function shakeTrauma(amp: number): number {
  if (!Number.isFinite(amp) || amp <= 0) return 0;
  return Math.sqrt(Math.min(1, amp / SHAKE_MAX));
}

/** Rider height the squash spring jumps to on a kicker / hop launch (a tall stretch) and on a ring or star catch (a pop). */
export const TAKEOFF_STRETCH = 1.14, CATCH_POP = 1.07;
