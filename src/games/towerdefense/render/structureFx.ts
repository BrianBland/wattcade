// Timings of towers and the outpost reacting to the game: parts that drop in and land, level pips, base damage states.

/** A dropping part falls for this long, matching the clank in the `boltOn` sound. */
export const FALL_S = 0.2;
/** On a fresh build the base lands first, then the head. */
export const HEAD_DELAY_S = 0.22;

/** New-pip flash strength after an upgrade (0..1 over 0.9 s). */
export const pipFlash = (age: number) => (age < 0 || age > 0.9 ? 0 : 1 - age / 0.9);

/** Base damage states by HP fraction. The deck's scars go up a stage at 50% and 25%. */
export function damageState(hpFrac: number) {
  return { sparks: hpFrac < 0.75, steam: hpFrac < 0.5, lights: hpFrac < 0.25, stage: hpFrac < 0.25 ? 2 : hpFrac < 0.5 ? 1 : 0 };
}
/** Seconds between alarm sounds while the base is critical. */
export const ALARM_EVERY_S = 2.5;
