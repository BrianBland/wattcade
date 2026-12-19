import type { State } from '../sim/game';
import { look } from './scene';
import type { Layout } from './layout';

// Running surface for each room, authored as height keys over a repeating stretch of world.
// u is in screens of travel, h is -1 (lowest) to 1 (highest). A trailing 1 makes the segment
// that ends at that key a straight ramp, otherwise it eases. Gaps are chasms the runner leaps.
// Lips of a gap stay at h <= 0.5 so the leap fits under the header at the smallest layout.
type Key = [u: number, h: number, straight?: 1];
type Profile = { period: number; keys: Key[]; gaps: Array<[number, number]> };
export const profiles: Profile[] = [
  // Bell yard: grave mounds, then a drop off a mausoleum roof.
  {
    period: 3.2,
    keys: [
      [0, 0],
      [0.5, 0.35],
      [1, 0.1],
      [1.5, 0.45],
      [1.92, 0.45],
      [2.12, 0.1],
      [2.45, -0.5],
      [2.85, 0.2],
      [3.2, 0],
    ],
    gaps: [[1.93, 2.11]],
  },
  // Puppet march: stage risers stepping up, a leap down, then the orchestra pit.
  {
    period: 3.6,
    keys: [
      [0, 0],
      [0.3, 0],
      [0.46, 0.4],
      [0.9, 0.4],
      [1.06, 0.8],
      [1.3, 0.8],
      [1.5, 0.5],
      [1.7, 0.2],
      [2.1, 0.2],
      [2.3, -0.6],
      [2.8, -0.6],
      [3.1, 0.2],
      [3.6, 0],
    ],
    gaps: [[1.51, 1.69]],
  },
  // Kennel car: flat carriage roofs at three heights with a leap between each.
  {
    period: 2.4,
    keys: [
      [0, 0.25],
      [0.5, 0.25],
      [0.68, 0.5],
      [1.2, 0.5],
      [1.38, 0.05],
      [1.9, 0.05],
      [2.08, 0.25],
      [2.4, 0.25],
    ],
    gaps: [
      [0.5, 0.68],
      [1.2, 0.38 + 1],
      [1.9, 2.08],
    ],
  },
  // Red market: pitched roofs and two alley leaps, the second down to street level.
  {
    period: 3.4,
    keys: [
      [0, 0],
      [0.35, 0.55, 1],
      [0.7, 0.1, 1],
      [0.9, 0.1],
      [1.08, 0.25],
      [1.5, 0.7, 1],
      [1.8, 0.7],
      [2.1, 0.2, 1],
      [2.25, 0.2],
      [2.45, -0.4],
      [2.9, -0.4],
      [3.4, 0],
    ],
    gaps: [
      [0.9, 1.08],
      [2.25, 2.45],
    ],
  },
  // Shield line: one long ramp up the rampart, a parapet, a leap and the ditch.
  {
    period: 4,
    keys: [
      [0, 0],
      [1.2, 0.85, 1],
      [1.7, 0.85],
      [1.92, 0.5],
      [2.3, 0.5],
      [2.5, 0.1],
      [3, 0.1],
      [3.3, -0.6],
      [3.7, -0.6],
      [4, 0],
    ],
    gaps: [[2.3, 2.5]],
  },
  // Bone ferry: low rafts with a hop between two of them.
  {
    period: 3,
    keys: [
      [0, 0],
      [0.6, 0.3],
      [1.1, -0.3],
      [1.2, -0.3],
      [1.36, -0.15],
      [1.9, 0.35],
      [2.5, -0.1],
      [3, 0],
    ],
    gaps: [[1.2, 1.36]],
  },
  // Mirror hall: long faceted ramps, a leap off the crest and a deep slide.
  {
    period: 3,
    keys: [
      [0, 0],
      [0.8, 0.5, 1],
      [1.02, 0.5],
      [1.2, 0.35],
      [1.9, -0.7, 1],
      [2.25, -0.7],
      [2.65, 0.2],
      [3, 0],
    ],
    gaps: [[1.02, 1.2]],
  },
  // Bell foundry: two grinding climbs out of the casting pit with a leap over the pour.
  {
    period: 3.6,
    keys: [
      [0, -0.7],
      [1.5, 0.5, 1],
      [1.7, 0.5],
      [1.92, -0.1],
      [2.3, -0.1],
      [3.1, 0.75, 1],
      [3.25, 0.75],
      [3.6, -0.7],
    ],
    gaps: [[1.7, 1.92]],
  },
  // Procession: the grand stair down the nave, then back up to the next landing.
  {
    period: 3,
    keys: [
      [0, 0.75],
      [0.2, 0.75],
      [1.6, -0.6, 1],
      [2, -0.6],
      [2.55, 0.75],
      [3, 0.75],
    ],
    gaps: [],
  },
  // Archbishop: over the buttress arcs of the cathedral roof.
  {
    period: 3.2,
    keys: [
      [0, 0],
      [0.5, 0.7],
      [1, 0.1],
      [1.1, 0.1],
      [1.3, 0.1],
      [1.8, 0.8],
      [2.3, 0.8],
      [2.6, -0.5],
      [2.9, -0.5],
      [3.2, 0],
    ],
    gaps: [[1.1, 1.3]],
  },
  // Last chase: a viaduct coming apart, a leap every few strides.
  {
    period: 2.6,
    keys: [
      [0, 0.2],
      [0.5, 0.5],
      [0.72, 0.05],
      [1.2, 0.05],
      [1.5, 0.5],
      [1.75, 0.5],
      [1.97, -0.4],
      [2.3, -0.4],
      [2.6, 0.2],
    ],
    gaps: [
      [0.5, 0.72],
      [1.75, 1.97],
    ],
  },
  // Daybreak: an easy rolling causeway.
  {
    period: 4,
    keys: [
      [0, 0],
      [1, 0.4],
      [2, -0.5],
      [3, 0.25],
      [4, 0],
    ],
    gaps: [],
  },
];

function height(p: Profile, v: number) {
  const k = p.keys;
  for (let i = 1; i < k.length; i++)
    if (v <= k[i][0]) {
      const a = k[i - 1],
        b = k[i];
      const q = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0] || 1)));
      return a[1] + (b[1] - a[1]) * (b[2] ? q : q * q * (3 - 2 * q));
    }
  return k[k.length - 1][1];
}
const ease = (n: number) => {
  const q = Math.max(0, Math.min(1, n));
  return q * q * (3 - 2 * q);
};

export type Span = { x0: number; x1: number; y0: number; y1: number };
export type Track = {
  /** Render y for feet, including the leap over a chasm. */
  floor(x: number): number;
  /** 0 on the ground, else lift above the line between the two lips. */
  jump(x: number): number;
  /** The built surface without the leap. Inside a chasm it is the line between the lips. */
  solid(x: number): number;
  /** Chasms near the screen, left to right, in screen fractions with the y of each lip. */
  spans: Span[];
  travel: number;
  /** Highest and lowest y the surface can reach in this layout. */
  top: number;
  low: number;
};

export function terrain(s: State, l: Layout, motion: number): Track {
  const p = profiles[look(s)] ?? profiles[0];
  const travel = s.travel;
  const tall = Math.max(0, l.H - 580);
  const up = Math.max(20, Math.min(l.ground - 290, 85 + tall * 0.3));
  const down = Math.max(0, Math.min(l.H - 173 - l.ground, 32 + tall * 0.15));
  // Each room starts and ends level, so the surface never snaps when the room changes.
  const env = ease(s.sec / 2.5) * ease((s.stage.len - s.sec) / 2.5) * (motion ? 1 : 0.5);
  const peak = Math.min(70, 40 + tall * 0.1) * env;
  const bob = s.stage.theme === 'ferry' && motion ? 3 * env : 0;
  const at = (h: number, u: number) =>
    l.ground - (h > 0 ? h * up : h * down) * env + (bob ? Math.sin(s.t * 1.3 + u * 4) * bob : 0);
  const wrap = (u: number) => ((u % p.period) + p.period) % p.period;
  const gapAt = (v: number) => {
    for (const g of p.gaps) if (v > g[0] && v < g[1]) return g;
  };
  function solid(x: number) {
    const u = travel + x,
      v = wrap(u),
      g = gapAt(v);
    if (!g) return at(height(p, v), u);
    const q = (v - g[0]) / (g[1] - g[0]);
    const y0 = at(height(p, g[0]), u - v + g[0]),
      y1 = at(height(p, g[1]), u - v + g[1]);
    return y0 + (y1 - y0) * q;
  }
  function floor(x: number) {
    const v = wrap(travel + x),
      g = gapAt(v),
      y = solid(x);
    if (!g) return y;
    const q = (v - g[0]) / (g[1] - g[0]);
    // Wider chasms get a higher arc, so takeoff and landing never kick harder than a stride.
    const lift = Math.min(peak, (g[1] - g[0]) * l.W * 0.19 * env);
    return Math.max(l.ground - up, y - 4 * q * (1 - q) * lift);
  }
  const spans: Span[] = [];
  for (let c = Math.floor((travel - 0.4) / p.period); c * p.period < travel + 1.4; c++)
    for (const g of p.gaps) {
      const u0 = c * p.period + g[0],
        u1 = c * p.period + g[1];
      if (u1 > travel - 0.4 && u0 < travel + 1.4)
        spans.push({
          x0: u0 - travel,
          x1: u1 - travel,
          y0: at(height(p, g[0]), u0),
          y1: at(height(p, g[1]), u1),
        });
    }
  return {
    floor,
    jump: (x) => solid(x) - floor(x),
    solid,
    spans,
    travel,
    top: l.ground - up,
    low: l.ground + down + (bob ? 3 : 0),
  };
}
