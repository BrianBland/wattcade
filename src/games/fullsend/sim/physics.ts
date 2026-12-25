// Pure rocket-bike physics. Everything is in metres, seconds and FTP fractions so it is the same game at any FTP.
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Rocket cruise speed (m/s) for a power, as an FTP fraction. Linear: 1.0 FTP = `speedPerFtp`. */
export const targetSpeed = (ftpFrac: number, speedPerFtp: number) => speedPerFtp * clamp(ftpFrac, 0, 2.5);

/** First-order spool toward the target speed (time constant `tau` s). */
export const spool = (v: number, target: number, dt: number, tau: number) => v + (target - v) * (1 - Math.exp(-dt / Math.max(0.05, tau)));

/** Horizontal distance of a ballistic leap from a lip at `angleDeg`, landing at the same height. */
export function leapRange(v: number, angleDeg: number, g: number): number {
  return (v * v * Math.sin((2 * angleDeg * Math.PI) / 180)) / g;
}

export type Medal = 0 | 1 | 2 | 3; // none, bronze, silver, gold
export function medalFor(ftpFrac: number, th: readonly [number, number, number]): Medal {
  return ftpFrac >= th[2] ? 3 : ftpFrac >= th[1] ? 2 : ftpFrac >= th[0] ? 1 : 0;
}
export const MEDAL_NAMES = ['Missed', 'Bronze', 'Silver', 'Gold'] as const;

/** Obstacles smashed: all of them at gold, scaling down to none at 70 % of bronze. */
export function smashCount(ftpFrac: number, th: readonly [number, number, number], n: number): number {
  if (ftpFrac >= th[2]) return n;
  const lo = th[0] * 0.7;
  return clamp(Math.floor((n * (ftpFrac - lo)) / (th[2] - lo)), 0, n - 1);
}

export type Landing = 'perfect' | 'good' | 'ok' | 'bad';
/** Grade a landing by how far the bike's pitch is from the slope it lands on (degrees thresholds). */
export function landingGrade(diffRad: number, perfectDeg = 8, goodDeg = 15, badDeg = 28): Landing {
  const d = (Math.abs(diffRad) * 180) / Math.PI;
  return d <= perfectDeg ? 'perfect' : d <= goodDeg ? 'good' : d <= badDeg ? 'ok' : 'bad';
}
