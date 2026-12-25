// Ballistic sweeps against level solids (owner: Run). Pure and analytical: every arc is
// y = y0 + vy·t − g·t²/2, x = x0 + vx·t, so contacts solve quadratics instead of stepping.
import type { Solid } from './types';
import { BODY, HALF } from './tune';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const fr = (n: number) => n - Math.floor(n);
export const hash = (a: number, b = 0) => fr(Math.sin(a * 91.17 + b * 47.3 + 3.1) * 43758.5453);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Smoothstep, clamped to 0..1. */
export const ease = (u: number) => {
  const q = clamp01(u);
  return q * q * (3 - 2 * q);
};

/** Top surface height of a solid at x (slopes interpolate to topR). */
export const topAt = (s: Solid, x: number) =>
  s.topR === undefined ? s.top : s.top + (s.topR - s.top) * clamp01((x - s.x0) / (s.x1 - s.x0 || 1));
/** Slope dy/dx of a solid's top. */
export const slopeOf = (s: Solid) => (s.topR === undefined ? 0 : (s.topR - s.top) / (s.x1 - s.x0 || 1));

export type Hit = { t: number; x: number; y: number; type: 'top' | 'face' | 'head' | 'back'; solid: Solid };

/** Descending root of y0 + v·t − g·t²/2 = h, or NaN. */
function down(y0: number, v: number, g: number, h: number) {
  if (g <= 0) return v < 0 ? (h - y0) / v : NaN;
  const d = v * v - 2 * g * (h - y0);
  return d < 0 ? NaN : (v + Math.sqrt(d)) / g;
}
/** Ascending root (first crossing going up), or NaN. */
function up(y0: number, v: number, g: number, h: number) {
  if (g <= 0) return v > 0 ? (h - y0) / v : NaN;
  const d = v * v - 2 * g * (h - y0);
  return d < 0 ? NaN : (v - Math.sqrt(d)) / g;
}

/**
 * First contact of the hero's body (a HALF-wide, `body`-tall box with feet at y) flying ballistically.
 * `top` = landing on a solid, `face` = flying into a wall ahead, `back` = into a wall behind,
 * `head` = bonking a ceiling. Contacts at t ≤ eps are ignored so a take-off never hits its own floor.
 */
export function sweep(
  solids: readonly Solid[],
  x0: number,
  y0: number,
  vx: number,
  vy: number,
  g: number,
  tMax: number,
  body = BODY,
  eps = 1e-4,
  skip?: readonly Solid[],
): Hit | null {
  let best: Hit | null = null;
  const take = (t: number, type: Hit['type'], s: Solid) => {
    if (!(t > eps) || t > tMax || (best && t >= best.t)) return;
    // Leaving a surface: its own top right under the take-off is not a landing.
    if (skip && type === 'top' && t < 0.12 && skip.includes(s)) return;
    best = { t, x: x0 + vx * t, y: y0 + vy * t - (g * t * t) / 2, type, solid: s };
  };
  for (const s of solids) {
    // Landing: feet cross the (possibly sloped) top going down, with the feet over the top.
    // The top as a line (extrapolated, not clamped) so the relative motion below stays exact.
    const b = slopeOf(s),
      c = s.top + b * (x0 - s.x0);
    // Relative to the top line under the moving feet: y − top(x(t)) = (y0 − c) + (vy − b·vx)·t − g t²/2.
    const tl = down(y0 - c, vy - b * vx, g, 0);
    if (tl > eps) {
      const xl = x0 + vx * tl;
      const vyl = vy - g * tl;
      if (xl >= s.x0 - 0.02 && xl <= s.x1 + 0.02 && vyl - b * vx <= 0) take(tl, 'top', s);
    }
    // Walls: the body's leading edge reaches a face while the feet are below that face's top.
    if (vx > 0 && x0 + HALF <= s.x0 + 0.03) {
      // Already touching the face counts as hitting it at once.
      const tf = Math.max(eps * 2, (s.x0 - (x0 + HALF)) / vx);
      const yf = y0 + vy * tf - (g * tf * tf) / 2;
      if (yf < topAt(s, s.x0) - 0.03 && yf + body > s.bottom) take(tf, 'face', s);
    } else if (vx < 0 && x0 - HALF >= s.x1 - 0.03) {
      const tf = Math.max(eps * 2, (s.x1 - (x0 - HALF)) / vx);
      const yf = y0 + vy * tf - (g * tf * tf) / 2;
      if (yf < topAt(s, s.x1) - 0.03 && yf + body > s.bottom) take(tf, 'back', s);
    }
    // Ceilings: the head crosses a bottom going up while overlapping in x.
    if (y0 + body <= s.bottom + 1e-6) {
      const th = up(y0 + body, vy, g, s.bottom);
      if (th > eps) {
        const xh = x0 + vx * th;
        if (xh + HALF > s.x0 && xh - HALF < s.x1) take(th, 'head', s);
      }
    }
  }
  return best;
}

/** True when the hero's box at (x, y) overlaps a solid's interior (slack trims touching contacts). */
export function inside(solids: readonly Solid[], x: number, y: number, body = BODY, slack = 0.04, step = 0): Solid | null {
  for (const s of solids) {
    if (x + HALF - slack <= s.x0 || x - HALF + slack >= s.x1) continue;
    const top = Math.min(topAt(s, Math.max(s.x0, x - HALF)), topAt(s, Math.min(s.x1, x + HALF)));
    // `step`: a ledge this low under the leading foot is stepped onto, not walked into.
    if (y + slack < top - step && y + body - slack > s.bottom) return s;
  }
  return null;
}

/** Position and velocity on a ballistic arc after t seconds. */
export const arcAt = (x0: number, y0: number, vx: number, vy: number, g: number, t: number) => ({
  x: x0 + vx * t,
  y: y0 + vy * t - (g * t * t) / 2,
  vx,
  vy: vy - g * t,
});

/** Take-off vy that lands at (dx, dy) relative to the take-off at horizontal speed vx. */
export const launchVy = (dx: number, dy: number, vx: number, g: number) => {
  const t = dx / vx;
  return (dy + (g * t * t) / 2) / t;
};
