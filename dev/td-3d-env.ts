// The test page's road and ground, as the aliens walk them: shared by the page and the animation worker
// (td-3d-anim.worker.ts), which must pose the crowd on exactly the same path and terrain.
import * as THREE from 'three';
import { V, clamp, smooth, fbm } from './td-3d-util';

export const ROAD: THREE.Vector2[] = (() => {
  const c = new THREE.SplineCurve([-9, -5, -2.6, 0, 2.6, 5.2, 9].map((x, i) => new THREE.Vector2(x, [2.9, 2.8, 1.5, 0.35, -0.55, -1.1, -1.2][i])));
  return c.getSpacedPoints(160);
})();

/** arc length at each road point */
export const ROAD_S: number[] = [0]; for (let i = 1; i < ROAD.length; i++) ROAD_S.push(ROAD_S[i - 1] + ROAD[i].distanceTo(ROAD[i - 1]));
export function roadAt(s: number) {
  const L = ROAD_S[ROAD_S.length - 1], q = clamp(s, 0, L - 1e-4);
  let i = 1; while (ROAD_S[i] < q) i++;
  const a = ROAD[i - 1], b = ROAD[i], t = (q - ROAD_S[i - 1]) / (ROAD_S[i] - ROAD_S[i - 1]), len = b.distanceTo(a);
  // smooth the tangent across polyline corners
  const nb = ROAD[Math.min(ROAD.length - 1, i + 1)], pa = ROAD[Math.max(0, i - 2)];
  const t0x = (b.x - pa.x), t0z = (b.y - pa.y), t1x = (nb.x - a.x), t1z = (nb.y - a.y);
  let tx = t0x + (t1x - t0x) * t, tz = t0z + (t1z - t0z) * t; const n = Math.hypot(tx, tz) || 1; tx /= n; tz /= n; void len;
  return { x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, tx, tz };
}

/** the ground mesh's heights (271 × 181 vertices of a PlaneGeometry), read off as the feet stand on them */
export interface Grid { y: Float32Array; x0: number; z0: number; dx: number; dz: number }
export function gridGround(GRID: Grid, x: number, z: number, outside: (x: number, z: number) => number): number {
  const fx = (x - GRID.x0) / GRID.dx, fz = (z - GRID.z0) / GRID.dz, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= 270 || j >= 180) return outside(x, z);
  const u = fx - i, v = fz - j, Y = GRID.y, k = j * 271 + i;
  // the mesh's own triangles (a, c, b / b, c, d in PlaneGeometry order): exact on its surface
  return u + v <= 1 ? Y[k] + (Y[k + 1] - Y[k]) * u + (Y[k + 271] - Y[k]) * v : Y[k + 272] + (Y[k + 271] - Y[k + 272]) * (1 - u) + (Y[k + 1] - Y[k + 272]) * (1 - v);
}

export const ROAD_HALF = 0.78;
/** signed distance to the road centre line (+ = right of travel) and arc position */
export function roadDist(x: number, z: number): { d: number; s: number } {
  let best = 1e9, sd = 0, bs = 0, acc = 0;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const a = ROAD[i], b = ROAD[i + 1], ex = b.x - a.x, ez = b.y - a.y, L2 = ex * ex + ez * ez;
    const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1), px = a.x + ex * t, pz = a.y + ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; sd = Math.sign(ex * (z - a.y) - ez * (x - a.x)) * d; bs = acc + Math.sqrt(L2) * t; }
    acc += Math.sqrt(L2);
  }
  return { d: sd, s: bs };
}

export const TOWER_AT = V(-1.55, 0, -1.05);
export const PADS = [V(1.55, 0, -2.45), V(-4.1, 0, 0.35), V(4.2, 0, 0.75), V(-1.3, 0, 3.0)];
/** the terrain's own height (the ground mesh samples it; between its vertices the feet read the mesh, gridGround) */
export function groundHeight(x: number, z: number): number {
  const { d } = roadDist(x, z), ad = Math.abs(d);
  const rock = (fbm(x * 0.9, z * 0.9, 3) - 0.5) * 0.35 + (fbm(x * 3.1, z * 3.1, 9) - 0.5) * 0.08;
  const road = -0.05 + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02 - Math.exp(-((Math.abs(d) - 0.33) ** 2) / 0.004) * 0.02;
  const berm = Math.exp(-((ad - ROAD_HALF - 0.12) ** 2) / 0.02) * 0.06;
  let h = THREE.MathUtils.lerp(road, rock + 0.06, smooth(ROAD_HALF - 0.1, ROAD_HALF + 0.35, ad)) + berm;
  for (const p of [...PADS, TOWER_AT]) h = THREE.MathUtils.lerp(0.02, h, smooth(0.55, 0.85, Math.hypot(x - p.x, z - p.z)));
  return h;
}
