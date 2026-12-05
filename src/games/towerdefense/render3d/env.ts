// The test page's road and ground, as the aliens walk them: shared by the page and the animation worker
// (anim.worker.ts), which must pose the crowd on exactly the same path and terrain.
//
// Two worlds: the hero diorama (one road across an 18 × 12 slab, the default) and a campaign map (?map=Outpost I),
// laid out as the game shows it in landscape: the turret on the left, the hive off the right edge.
import * as THREE from 'three';
import { V, clamp, smooth, fbm } from './util';
import { BAKED_LEVELS } from '../sim/baked';
import { levelGeometry, type TdLevel } from '../sim/level';
import { FIELD_H, FIELD_W } from '../sim/road';

/** world units per game unit on a map: the game's road (half width 4) as wide as the diorama's */
export const K = 0.2;
/** game field point → world (x, z): game y runs right to left (turret left), game x top to bottom */
export const toWorld = (p: { x: number; y: number }) => ({ x: (FIELD_H / 2 - p.y) * K, z: (p.x - FIELD_W / 2) * K * MZ });
/**
 * -1 while the game's level is mirrored across the map's long axis (game x flips), so its hive lies on the far side of
 * the 3D view (top right): set by useLevel; game directions turn into world ones through it too (world z × MZ).
 */
export let MZ = 1;
/** whether a level's hive (where its road enters the field) lies on the near half, so the 3D view mirrors it */
export const mirrors = (level: TdLevel) => { const p = levelGeometry(level).road.find((q) => q.y >= 0 && q.x >= 0 && q.x <= FIELD_W) ?? level.hiveMouth; return p.x > FIELD_W / 2; };
export interface MapSpec {
  level: TdLevel; key: string;
  /** every route's walk (spawn edge to turret), world (x, z) */
  roads: THREE.Vector2[][];
  bridges: THREE.Vector3[]; base: THREE.Vector3; mouth: THREE.Vector3; baseR: number; padR: number;
  /** the slab: field plus a margin, and room off the right edge for the hive's cave */
  x0: number; x1: number; z0: number; z1: number;
}
/** a campaign map by name ('Outpost I') or key */
export function mapSpec(name: string): MapSpec | null {
  const key = Object.keys(BAKED_LEVELS).find((k) => k === name || BAKED_LEVELS[k].name.toLowerCase() === name.toLowerCase());
  return key ? specOf(BAKED_LEVELS[key], key) : null;
}
/** any level (a campaign map, a generated Quick Ride or Endless map) as the 3D world lays it out */
export function specOf(level: TdLevel, key = level.name): MapSpec {
  const geo = levelGeometry(level), w = (p: { x: number; y: number }, y = 0) => { const q = toWorld(p); return V(q.x, y, q.z); };
  const roads = geo.lanes.map((l) => { const pts: THREE.Vector2[] = []; for (let d = 0; d < l.length; d += 0.75) { const q = toWorld(l.at(d)); pts.push(new THREE.Vector2(q.x, q.z)); } const e = toWorld(l.at(l.length)); pts.push(new THREE.Vector2(e.x, e.z)); return pts; });
  const M = 0.7;
  return {
    level, key, roads, bridges: (level.bridges ?? []).map((b) => w(b)), base: w(level.turret), mouth: w(level.hiveMouth), baseR: level.turretR * K, padR: 4.2 * K,
    x0: toWorld({ x: 0, y: FIELD_H }).x - M, x1: toWorld({ x: 0, y: level.spawnY }).x + 2.6, z0: -FIELD_W / 2 * K - M, z1: FIELD_W / 2 * K + M,
  };
}
export let MAP: MapSpec | null = null;

export let ROAD: THREE.Vector2[] = (() => {
  const c = new THREE.SplineCurve([-9, -5, -2.6, 0, 2.6, 5.2, 9].map((x, i) => new THREE.Vector2(x, [2.9, 2.8, 1.5, 0.35, -0.55, -1.1, -1.2][i])));
  return c.getSpacedPoints(160);
})();
/** every road on the ground (the diorama has one) */
export let ROADS: THREE.Vector2[][] = [ROAD];
/** arc length at each road point */
export let ROAD_S: number[] = arcs(ROAD);
function arcs(r: THREE.Vector2[]) { const s = [0]; for (let i = 1; i < r.length; i++) s.push(s[i - 1] + r[i].distanceTo(r[i - 1])); return s; }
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

/** the ground mesh's heights (nx × nz vertices of a PlaneGeometry), read off as the feet stand on them */
export interface Grid { y: Float32Array; x0: number; z0: number; dx: number; dz: number; nx: number; nz: number }
export function gridGround(GRID: Grid, x: number, z: number, outside: (x: number, z: number) => number): number {
  const fx = (x - GRID.x0) / GRID.dx, fz = (z - GRID.z0) / GRID.dz, i = Math.floor(fx), j = Math.floor(fz), n = GRID.nx;
  if (i < 0 || j < 0 || i >= n - 1 || j >= GRID.nz - 1) return outside(x, z);
  const u = fx - i, v = fz - j, Y = GRID.y, k = j * n + i;
  // the mesh's own triangles (a, c, b / b, c, d in PlaneGeometry order): exact on its surface
  return u + v <= 1 ? Y[k] + (Y[k + 1] - Y[k]) * u + (Y[k + n] - Y[k]) * v : Y[k + n + 1] + (Y[k + n] - Y[k + n + 1]) * (1 - u) + (Y[k + 1] - Y[k + n + 1]) * (1 - v);
}

export let ROAD_HALF = 0.78;
/** signed distance to the nearest road's centre line (+ = right of travel), the arc position along that road, and
 *  which road */
export function roadDist(x: number, z: number): { d: number; s: number; r: number } {
  let best = 1e9, sd = 0, bs = 0, br = 0;
  for (let r = 0; r < ROADS.length; r++) {
    const R = ROADS[r]; let acc = 0;
    for (let i = 0; i < R.length - 1; i++) {
      const a = R[i], b = R[i + 1], ex = b.x - a.x, ez = b.y - a.y, L2 = ex * ex + ez * ez, L = Math.sqrt(L2);
      // far segments are skipped on a cheap bound (a map's roads have thousands)
      if (Math.abs(x - a.x) - L > best || Math.abs(z - a.y) - L > best) { acc += L; continue; }
      const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1), px = a.x + ex * t, pz = a.y + ez * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; sd = Math.sign(ex * (z - a.y) - ez * (x - a.x)) * d; bs = acc + L * t; br = r; }
      acc += L;
    }
  }
  return { d: sd, s: bs, r: br };
}

export let TOWER_AT = V(-1.55, 0, -1.05);
export let PADS = [V(1.55, 0, -2.45), V(-4.1, 0, 0.35), V(4.2, 0, 0.75), V(-1.3, 0, 3.0)];
/** the slab's extent */
export let EXTENT = { x0: -9, x1: 9, z0: -6, z1: 6 };

/** switch to a campaign map (the page and the animation worker both call it before building anything) */
export function setMap(name: string | null): MapSpec | null {
  MZ = 1; MAP = name ? mapSpec(name) : null;
  if (!MAP) return null;
  return layMap();
}
/** switch to a level the game is playing (the 3D game renderer, world.ts) */
export function useLevel(level: TdLevel): MapSpec {
  MZ = mirrors(level) ? -1 : 1; MAP = specOf(level);
  return layMap();
}
function layMap(): MapSpec {
  if (!MAP) throw new Error('no map');
  ROADS = MAP.roads; ROAD = ROADS[0]; ROAD_S = arcs(ROAD); ROAD_HALF = MAP.level.roadHalfWidth * K * 0.98;
  PADS = MAP.level.pads.map((p) => { const q = toWorld(p); return V(q.x, 0, q.z); });
  TOWER_AT = PADS[0].clone();
  EXTENT = { x0: MAP.x0, x1: MAP.x1, z0: MAP.z0, z1: MAP.z1 };
  // the hive's cave: its mouth where the walk begins, the hill around it behind
  { const a = roadAt(0); CAVE = { x: a.x, z: a.z, tx: a.tx, tz: a.tz }; }
  // each bridge: where the road passes it first (underneath) and again (on the deck)
  BRIDGES = MAP.bridges.map((b) => {
    const near: number[] = []; let acc = 0;
    for (let i = 0; i < ROAD.length - 1; i++) { const a = ROAD[i], c = ROAD[i + 1], L = a.distanceTo(c); if (Math.hypot((a.x + c.x) / 2 - b.x, (a.y + c.y) / 2 - b.z) < ROAD_HALF) near.push(acc + L / 2); acc += L; }
    near.sort((u, v) => u - v);
    const s1 = near[0], s2 = near.filter((q) => q > s1 + 4).reduce((u, q) => (u < 0 ? q : u), -1);
    const top = roadBed(b.x, b.z) + DECK, at = roadAt(s2);
    return { x: b.x, z: b.z, s1, s2, top, tx: at.tx, tz: at.tz };
  }).filter((b) => b.s2 > 0);
  for (const p of PADS) p.y = groundHeight(p.x, p.z);
  return MAP;
}

/** the hive's cave mouth (where the walk starts) and the road's direction out of it */
export let CAVE: { x: number; z: number; tx: number; tz: number } | null = null;
/** the cave's arch: half its inner width and its inner height; the hill it is cut into rises to HILL_TOP */
export const caveHalf = () => ROAD_HALF + 0.12;
export const CAVE_H = 0.62, CAVE_TOP = 1.05;
/** how far the vault runs in before the hill closes over the road (its throat is black by then) */
export const CAVE_DEEP = 1.1;
/** a point in the cave's frame: `back` behind the mouth (into the hill), `side` across the road */
export function caveFrame(x: number, z: number) { const c = CAVE!, dx = x - c.x, dz = z - c.z; return { back: -(dx * c.tx + dz * c.tz), side: dx * -c.tz + dz * c.tx }; }
/** a bridge deck: the later pass of the road climbs over the earlier one */
export interface Bridge { x: number; z: number; s1: number; s2: number; top: number; tx: number; tz: number }
export let BRIDGES: Bridge[] = [];
/** deck height over the lower road, the deck's half length along the upper road, and each ramp's length */
export const DECK = 0.52;
export const spanHalf = () => ROAD_HALF + 0.7;
const RAMP = 3.2;
/** 1 on the deck and its approaches, easing to 0 down each ramp */
export const rampK = (ds: number) => smooth(spanHalf() + 0.5 + RAMP, spanHalf() + 0.5, Math.abs(ds));
/** distance from a point to the road between arc positions s0 and s1, and the arc position there */
function roadDistRange(x: number, z: number, s0: number, s1: number) {
  let best = 1e9, bs = 0, acc = 0;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const a = ROAD[i], b = ROAD[i + 1], L = ROAD_S[i + 1] - ROAD_S[i];
    if (ROAD_S[i + 1] >= s0 && ROAD_S[i] <= s1) {
      const ex = b.x - a.x, ez = b.y - a.y, t = clamp(((x - a.x) * ex + (z - a.y) * ez) / (L * L), 0, 1), d = Math.hypot(x - a.x - ex * t, z - a.y - ez * t);
      if (d < best) { best = d; bs = acc + L * t; }
    }
    acc += L;
  }
  return { d: best, s: bs };
}
/** a walker's ground: on a bridge's deck while its walk (arc position s) is crossing it, else the terrain */
export function groundOn(x: number, z: number, s: number, terrain: (x: number, z: number) => number): number {
  for (const b of BRIDGES) if (Math.abs(s - b.s2) < spanHalf() + 0.25 && Math.hypot(x - b.x, z - b.z) < spanHalf() + ROAD_HALF) return Math.max(terrain(x, z), b.top);
  return terrain(x, z);
}

/** a map's rolling ground, before the road, pads and base are cut into it */
function hills(x: number, z: number) {
  // broad swells, mid-size knolls and ridges (ridged noise), and a little lumpiness
  const ridge = 1 - Math.abs(fbm(x * 0.22 + 5, z * 0.22, 84, 3) - 0.5) * 2;
  return (fbm(x * 0.09 + 11, z * 0.09 - 4, 81, 3) - 0.5) * 2.2 * HILL + (fbm(x * 0.3, z * 0.3, 82, 3) - 0.5) * 1.1 * HILL + smooth(0.55, 0.95, ridge) * 0.35 * HILL + (fbm(x * 1.1, z * 1.1, 83, 2) - 0.5) * 0.08;
}
/** how hilly a map is (?hills=) */
export let HILL = 1.7;
export function setHills(v: number) { HILL = v; }
/** the road bed: the hills smoothed (wide samples) so it rolls gently, sunk by INSET */
export let INSET = 0;
export function setInset(v: number) { INSET = v; }
/** a sunk road's wall: how far out from the road's edge it climbs to the ground (world units) */
export const CUT_WALL = 0.07;
function roadBed(x: number, z: number) {
  let h = 0; for (const [a, b] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [0.85, 0.85], [-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85]]) h += hills(x + a, z + b);
  return h / 9 - INSET;
}
function mapHeight(x: number, z: number): number {
  const M = MAP!, { d } = roadDist(x, z), ad = Math.abs(d), rough = (fbm(x * 3.1, z * 3.1, 9) - 0.5) * 0.05;
  const bed = roadBed(x, z), half = ROAD_HALF;
  const road = bed + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02 - Math.exp(-((ad - 0.33) ** 2) / 0.004) * (INSET > 0 ? 0.03 : 0.015);
  // the ground beside the road: rises from the bed into the hills over a soft bank; a sunk road (INSET) is carved
  // instead: a near-vertical chiselled wall whose line wanders a little, a bevelled lip along its top
  const ce = INSET > 0 ? (fbm(x * 1.3, z * 1.3, 7) - 0.5) * 0.09 + (fbm(x * 7, z * 7, 13) - 0.5) * 0.02 : 0, ac = ad + ce;
  const bank = INSET > 0 ? smooth(half - 0.02, half + CUT_WALL, ac) : smooth(half - 0.1, half + 0.35, ad);
  const lip = INSET > 0 ? Math.exp(-((ac - half - CUT_WALL - 0.05) ** 2) / 0.003) * 0.022 : Math.exp(-((ad - half - 0.12) ** 2) / 0.02) * 0.05;
  const field = THREE.MathUtils.lerp(bed + INSET, hills(x, z), smooth(half + 0.3, half + 2.2, ad)) + rough;
  let h = THREE.MathUtils.lerp(road, field, bank) + lip * bank;
  // pads and the turret's deck: level aprons at the hills' height there
  for (const p of PADS) { const r = Math.hypot(x - p.x, z - p.z); if (r < M.padR * 1.6) h = THREE.MathUtils.lerp(padHeight(p.x, p.z), h, smooth(M.padR * 1.05, M.padR * 1.5, r)); }
  const rb = Math.hypot(x - M.base.x, z - M.base.z); if (rb < M.baseR * 1.5) h = THREE.MathUtils.lerp(roadBed(M.base.x, M.base.z) + 0.02, h, smooth(M.baseR * 0.9, M.baseR * 1.4, rb));
  // the hive's hill: rises behind the cave mouth and around it; the cave's own vault (hive.ts) roofs the
  // cutting the road runs out of
  if (CAVE) {
    const { back, side } = caveFrame(x, z), as = Math.abs(side), bedC = roadBed(CAVE.x, CAVE.z);
    if (back > -0.3 && back < CAVE_DEEP && as < caveHalf() + 0.05) h = bedC + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02; // the floor under the vault
    else {
      // the hill: full height behind the mouth across a broad front, falling off a unit in front of it and to the
      // sides; a flared cutting leads the road in
      const rise = (back < 0 ? smooth(1.1, 0, -back) : 1) * smooth(4.4, 2.6, as);
      // a flared cutting leads the road in: its walls lean back instead of standing sheer
      const gw = caveHalf() + 0.25 + Math.max(0, -back) * 0.7, open = back < 0 ? smooth(gw, gw + 0.5, as) : back > CAVE_DEEP ? 1 : smooth(caveHalf() + 0.05, caveHalf() + 0.25, as);
      // (blended in by how much hill there is: a max against the cave's own floor level would flatten every hollow on
      // the map up to it)
      const k = rise * open;
      if (k > 0) h = Math.max(h, THREE.MathUtils.lerp(h, bedC + CAVE_TOP + (fbm(x * 1.7, z * 1.7, 61) - 0.5) * 0.35, k));
    }
  }
  // bridges: the later pass rides an embankment up to the deck; the earlier pass keeps its cutting underneath
  for (const b of BRIDGES) {
    if (Math.hypot(x - b.x, z - b.z) > spanHalf() + RAMP + 3) continue;
    const up = roadDistRange(x, z, b.s2 - spanHalf() - RAMP - 1, b.s2 + spanHalf() + RAMP + 1), k = rampK(up.s - b.s2);
    if (k <= 0) continue;
    const target = THREE.MathUtils.lerp(roadBed(x, z), b.top - 0.08, k) + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02 * (1 - k); // under the deck's ends
    if (target <= h) continue;
    // flat on top, then the embankment's sides fall away at about 1 in 1.4
    const across = 1 - smooth(ROAD_HALF + 0.1, ROAD_HALF + 0.25 + (target - h) * 1.4, up.d);
    const low = roadDistRange(x, z, b.s1 - spanHalf() - 2, b.s1 + spanHalf() + 2).d, cut = smooth(ROAD_HALF + 0.12, ROAD_HALF + 0.3, low);
    h = THREE.MathUtils.lerp(h, target, across * cut);
  }
  return h;
}
/** a pad's level: the ground around it (not the road bed, which would sink it into a pit) */
function padHeight(x: number, z: number) { let h = 0; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; h += hills(x + Math.cos(a) * 1.3, z + Math.sin(a) * 1.3); } return h / 8 + 0.02; }
/** the terrain's own height (the ground mesh samples it; between its vertices the feet read the mesh, gridGround) */
export function groundHeight(x: number, z: number): number {
  if (MAP) return mapHeight(x, z);
  const { d } = roadDist(x, z), ad = Math.abs(d);
  const rock = (fbm(x * 0.9, z * 0.9, 3) - 0.5) * 0.35 + (fbm(x * 3.1, z * 3.1, 9) - 0.5) * 0.08;
  const road = -0.05 + (fbm(x * 2, z * 2, 5) - 0.5) * 0.02 - Math.exp(-((Math.abs(d) - 0.33) ** 2) / 0.004) * 0.02;
  const berm = Math.exp(-((ad - ROAD_HALF - 0.12) ** 2) / 0.02) * 0.06;
  let h = THREE.MathUtils.lerp(road, rock + 0.06, smooth(ROAD_HALF - 0.1, ROAD_HALF + 0.35, ad)) + berm;
  for (const p of [...PADS, TOWER_AT]) h = THREE.MathUtils.lerp(0.02, h, smooth(0.55, 0.85, Math.hypot(x - p.x, z - p.z)));
  return h;
}
