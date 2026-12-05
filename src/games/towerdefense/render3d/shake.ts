// Screen shake for the 3D camera (game-feel item 1). The renderer keeps one trauma value (big hits raise it, it decays);
// the camera is moved by trauma² so small knocks stay subtle and big ones land, along smooth noise rather than a fresh
// random jump each frame (a 60 Hz random walk reads as jitter, not impact). Pure: world.ts applies it after the pose.

/** the 2D renderer's shake in px for a trauma (shake² × 1.6 × px per game unit): the 3D shake matches its size */
export const SHAKE_PX_PER_UNIT = 1.6;
/** most roll (radians) at trauma 1 */
export const SHAKE_ROLL = 0.012;

/** smooth noise in -1..1: three incommensurate sines (no allocation, no state) */
function wobble(t: number, seed: number): number {
  return (Math.sin(t * 31.7 + seed * 1.9) * 0.5 + Math.sin(t * 19.3 + seed * 4.1) * 0.3 + Math.sin(t * 47.1 + seed * 7.3) * 0.2);
}

/**
 * Camera offset for a trauma at time t (seconds): x/y in css px (screen right / up), roll in radians.
 * `pxPerUnit` = css px per game unit at the aim point, so the shake is as big on screen as the 2D one was.
 */
export function shakeOffset(trauma: number, t: number, pxPerUnit: number): { x: number; y: number; roll: number } {
  const k = Math.max(0, Math.min(1.5, trauma)), a = k * k;
  if (a < 1e-4) return { x: 0, y: 0, roll: 0 };
  const px = a * SHAKE_PX_PER_UNIT * pxPerUnit;
  return { x: wobble(t, 1) * px, y: wobble(t, 2) * px, roll: wobble(t, 3) * a * SHAKE_ROLL };
}

/** the rider's shake comfort: 'full', 'low' (a third) or 'off'; reduced motion on the device means low */
export type ShakeComfort = 'full' | 'low' | 'off';
export const COMFORT_SCALE: Record<ShakeComfort, number> = { full: 1, low: 0.35, off: 0 };
/** from `?shake=` (kept in localStorage td.shake), else the OS reduced-motion setting */
export function shakeComfort(): ShakeComfort {
  try {
    const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('shake');
    if (q === 'full' || q === 'low' || q === 'off') { localStorage.setItem('td.shake', q); return q; }
    const kept = localStorage.getItem('td.shake');
    if (kept === 'full' || kept === 'low' || kept === 'off') return kept;
  } catch { /* storage unavailable */ }
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'low' : 'full';
}
