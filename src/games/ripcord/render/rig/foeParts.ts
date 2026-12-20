// RIPCORD v3 Impact: cutout parts. Every foe and fodder body is cut into 3–5 puppet parts (head, torso, limbs,
// weapon) so a struck body can bend back, a launched one flails, and a heavy kill comes apart into tumbling pieces
// instead of one rotating card. Each opaque pixel of the source cutout goes to its nearest seed (a power diagram:
// seeds carry a weight), so the cuts are straight puppet seams. A part's joint is where it touches its parent.
// Pure maths on RGBA arrays (no DOM): the sprite cache rasterises parts at stage scale.

/** One seed: a part's name, its centre in the idle cutout (0..1 of width/height, facing +x, y down), the part it
 *  hangs from, its draw order, a weight (bigger wins more pixels) and how wildly it flails in a launch (radians). */
type Seed = { n: string; x: number; y: number; up?: string; z: number; s?: number; amp?: number };

const SEEDS: Record<string, readonly Seed[]> = {
  // v4 commons (bestiary.py cutouts). A `weapon` part is what the attack swings (foe.ts `attackPose`).
  monk: [
    // the cultist: a robed skeleton under a crown of magenta cables, a reliquary device on a pole
    { n: 'torso', x: 0.6, y: 0.6, z: 2, s: 1.3 },
    { n: 'head', x: 0.62, y: 0.3, up: 'torso', z: 4, amp: 0.7 },
    { n: 'cables', x: 0.2, y: 0.42, up: 'head', z: 1, amp: 1.2, s: 1.1 },
    { n: 'weapon', x: 0.9, y: 0.42, up: 'torso', z: 5, amp: 1.3, s: 0.8 },
    { n: 'legs', x: 0.58, y: 0.9, up: 'torso', z: 0, amp: 0.7 },
  ],
  acolyte: [
    // the scavenger: gas mask, scrap pack, a chainsaw held low in front
    { n: 'torso', x: 0.34, y: 0.42, z: 2, s: 1.3 },
    { n: 'head', x: 0.4, y: 0.12, up: 'torso', z: 4, amp: 0.6 },
    { n: 'weapon', x: 0.8, y: 0.66, up: 'torso', z: 5, amp: 1.0, s: 1.15 },
    { n: 'legs', x: 0.28, y: 0.9, up: 'torso', z: 1, amp: 0.8 },
  ],
  knight: [
    // the riot enforcer: shotgun arm behind, holo shield in front
    { n: 'torso', x: 0.42, y: 0.42, z: 2, s: 1.25 },
    { n: 'head', x: 0.46, y: 0.1, up: 'torso', z: 4, amp: 0.6 },
    { n: 'weapon', x: 0.12, y: 0.6, up: 'torso', z: 1, amp: 1.0 },
    { n: 'shield', x: 0.76, y: 0.48, up: 'torso', z: 5, amp: 1.1, s: 1.25 },
    { n: 'legB', x: 0.3, y: 0.9, up: 'torso', z: 0, amp: 0.8 },
    { n: 'legF', x: 0.56, y: 0.9, up: 'torso', z: 3, amp: 0.9 },
  ],
  hound: [
    { n: 'chest', x: 0.62, y: 0.45, z: 3, s: 1.2 },
    { n: 'head', x: 0.9, y: 0.4, up: 'chest', z: 4, amp: 0.8 },
    { n: 'hind', x: 0.28, y: 0.42, up: 'chest', z: 2, amp: 0.7, s: 1.1 },
    { n: 'legF', x: 0.72, y: 0.86, up: 'chest', z: 5, amp: 1.0 },
    { n: 'legB', x: 0.2, y: 0.86, up: 'hind', z: 1, amp: 1.0 },
  ],
  wraith: [
    // the glitch phantom
    { n: 'torso', x: 0.5, y: 0.4, z: 2, s: 1.2 },
    { n: 'head', x: 0.62, y: 0.12, up: 'torso', z: 4, amp: 0.6 },
    { n: 'robe', x: 0.48, y: 0.82, up: 'torso', z: 1, amp: 0.5, s: 1.2 },
    { n: 'weapon', x: 0.85, y: 0.36, up: 'torso', z: 3, amp: 1.2, s: 0.8 },
  ],
  brute: [
    // the hydraulic heavy: a ram fist in front, a claw arm behind
    { n: 'torso', x: 0.5, y: 0.38, z: 2, s: 1.35 },
    { n: 'head', x: 0.8, y: 0.3, up: 'torso', z: 4, amp: 0.5 },
    { n: 'weapon', x: 0.84, y: 0.82, up: 'torso', z: 5, amp: 1.0, s: 1.1 },
    { n: 'arm', x: 0.12, y: 0.74, up: 'torso', z: 1, amp: 0.9 },
    { n: 'legs', x: 0.46, y: 0.9, up: 'torso', z: 0, amp: 0.4 },
  ],
  rat: [
    { n: 'body', x: 0.45, y: 0.5, z: 2, s: 1.2 },
    { n: 'head', x: 0.86, y: 0.5, up: 'body', z: 3, amp: 0.8 },
    { n: 'tail', x: 0.08, y: 0.86, up: 'body', z: 1, amp: 1.4 },
  ],
  crow: [
    // the rotor drone: rotor on top, lens body, trailing cables
    { n: 'body', x: 0.5, y: 0.55, z: 2, s: 1.2 },
    { n: 'rotor', x: 0.5, y: 0.08, up: 'body', z: 3, amp: 1.2 },
    { n: 'tail', x: 0.35, y: 0.92, up: 'body', z: 1, amp: 1.2 },
  ],
  imp: [
    // the spark gremlin: its spark on a wire above its head
    { n: 'body', x: 0.5, y: 0.65, z: 1, s: 1.2 },
    { n: 'flame', x: 0.62, y: 0.08, up: 'body', z: 2, amp: 0.5 },
  ],
  doll: [
    { n: 'torso', x: 0.5, y: 0.45, z: 2, s: 1.1 },
    { n: 'head', x: 0.55, y: 0.12, up: 'torso', z: 4, amp: 1.0 },
    { n: 'legs', x: 0.5, y: 0.82, up: 'torso', z: 1, amp: 0.9 },
  ],
  beetle: [
    { n: 'shell', x: 0.42, y: 0.38, z: 2, s: 1.3 },
    { n: 'head', x: 0.86, y: 0.45, up: 'shell', z: 3, amp: 0.7 },
    { n: 'legs', x: 0.45, y: 0.9, up: 'shell', z: 1, amp: 1.0 },
  ],
  novice: [
    // the scavenger kid: gas mask, a pipe in the front hand
    { n: 'body', x: 0.45, y: 0.62, z: 2, s: 1.2 },
    { n: 'head', x: 0.6, y: 0.18, up: 'body', z: 3, amp: 0.8 },
    { n: 'staff', x: 0.9, y: 0.6, up: 'body', z: 4, amp: 1.3, s: 0.8 },
  ],
};

export type Part = {
  name: string;
  /** RGBA at the source cutout's size (only this part's pixels opaque). */
  data: Uint8ClampedArray;
  /** The joint (source px): where it meets its parent; the root's is its centroid. */
  jx: number;
  jy: number;
  /** Pixel centroid (source px): the pivot of a loose tumbling piece. */
  cx: number;
  cy: number;
  parent: number;
  z: number;
  amp: number;
  /** Opaque pixel count (tiny parts are skipped as loose pieces). */
  n: number;
};

type Src = { data: Uint8ClampedArray; w: number; h: number };
const cache = new Map<string, Part[] | null>();

/** The seed set for a cutout name ('knight-idle-bare' → knight), if it has one. */
export const seedsFor = (name: string): readonly Seed[] | undefined => SEEDS[name.split('-')[0]];

/** Cut a cutout into its puppet parts (cached by name; null when the kind has no seeds). Parts come back in draw
 *  order (back to front); `parent` indexes that same array. */
export function partsOf(name: string, src: Src | undefined): Part[] | null {
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  const seeds = seedsFor(name);
  if (!seeds || !src) {
    if (src) cache.set(name, null);
    return null;
  }
  const parts = cutParts(src, seeds);
  cache.set(name, parts);
  return parts;
}
export function releaseParts() {
  cache.clear();
}

/** Pure: assign every opaque pixel to its nearest weighted seed and find each part's joint and centroid. */
export function cutParts(src: Src, seeds: readonly Seed[]): Part[] {
  const { w, h, data } = src;
  const n = seeds.length;
  const own = new Int8Array(w * h).fill(-1);
  const sx = seeds.map((s) => s.x * w),
    sy = seeds.map((s) => s.y * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (data[i * 4 + 3] < 128) continue;
      let best = 0,
        bd = Infinity;
      for (let k = 0; k < n; k++) {
        const d = ((x - sx[k]) ** 2 + (y - sy[k]) ** 2) / (seeds[k].s ?? 1) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      own[i] = best;
    }
  const idx = new Map(seeds.map((s, k) => [s.n, k]));
  const out: Array<Part & { k: number }> = seeds.map((s, k) => {
    const d = new Uint8ClampedArray(w * h * 4);
    let cx = 0,
      cy = 0,
      cnt = 0,
      jx = 0,
      jy = 0,
      jn = 0;
    const up = s.up !== undefined ? idx.get(s.up) ?? -1 : -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (own[i] !== k) continue;
        d.set(data.subarray(i * 4, i * 4 + 4), i * 4);
        cx += x + 0.5;
        cy += y + 0.5;
        cnt++;
        if (up >= 0 && ((x > 0 && own[i - 1] === up) || (x < w - 1 && own[i + 1] === up) || (y > 0 && own[i - w] === up) || (y < h - 1 && own[i + w] === up))) {
          jx += x + 0.5;
          jy += y + 0.5;
          jn++;
        }
      }
    cx = cnt ? cx / cnt : sx[k];
    cy = cnt ? cy / cnt : sy[k];
    if (up < 0 || !jn) {
      // the root (or a part that never touches its parent) turns about its own centroid
      jx = cx;
      jy = cy;
      jn = 1;
    }
    return { name: s.n, data: d, jx: jx / jn, jy: jy / jn, cx, cy, parent: up, z: s.z, amp: s.amp ?? 0.6, n: cnt, k };
  });
  // draw order, back to front; remap parents into it
  const order = [...out].sort((a, b) => a.z - b.z);
  const at = new Map(order.map((p, i) => [p.k, i]));
  return order.map(({ k: _k, ...p }) => ({ ...p, parent: p.parent >= 0 ? at.get(p.parent)! : -1 }));
}

/** A part's pose: rotation about its joint (radians, sprite space y down, + clockwise) and a stretch. */
export type PartPose = { a: number; sx?: number; sy?: number };

/**
 * Compose each part's 2D transform (source px, sprite space) from per-part rotations about their joints, parents
 * first: returns [a, b, c, d, e, f] per part (canvas `transform` order).
 */
export function partMatrices(parts: readonly Part[], pose: (p: Part, i: number) => PartPose): Array<[number, number, number, number, number, number]> {
  const M: Array<[number, number, number, number, number, number]> = [];
  const done = new Array<boolean>(parts.length).fill(false);
  const solve = (i: number): [number, number, number, number, number, number] => {
    if (done[i]) return M[i];
    const p = parts[i];
    const parent: [number, number, number, number, number, number] = p.parent >= 0 ? solve(p.parent) : [1, 0, 0, 1, 0, 0];
    const q = pose(p, i);
    const c = Math.cos(q.a),
      s = Math.sin(q.a);
    const kx = q.sx ?? 1,
      ky = q.sy ?? 1;
    // local: translate(j) · rotate · scale · translate(−j)
    const a = c * kx,
      b = s * kx,
      cc = -s * ky,
      d = c * ky;
    const e = p.jx - (a * p.jx + cc * p.jy),
      f = p.jy - (b * p.jx + d * p.jy);
    const [A, B, C, D, E, F] = parent;
    M[i] = [A * a + C * b, B * a + D * b, A * cc + C * d, B * cc + D * d, A * e + C * f + E, B * e + D * f + F];
    done[i] = true;
    return M[i];
  };
  for (let i = 0; i < parts.length; i++) solve(i);
  return M;
}
