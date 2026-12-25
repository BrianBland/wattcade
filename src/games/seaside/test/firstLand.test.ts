// The first land after "Continue" (and after a change of world): the whole view in big tiles, then finer ones in their
// place. At no moment a hole, two tiles on one spot, or a square that goes back to bigger tiles.
import type * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { WorldDef } from '../world/def';
import { TileStreamer, type Leaf } from '../world/streaming';
import { TerrainLOD } from '../world/terrainLOD';
import { TileBuilder, type TileJob } from '../world/tileBuild';
import { getWorld } from '../world/worlds';
import { flatCorridor, flatWorld } from './fixtures';

type Square = { x0: number; z0: number; S: number };
const squares = (ls: Leaf[]) => ls.flatMap((l) => (l.job.kind === 'tile' ? [l.job as Square] : []));
const road = (ls: Leaf[]) => ls.flatMap((l) => (l.job.kind === 'road' ? [l.job.s0] : []));
/** The side of the square in `set` that this one lies in (itself included), or 0. */
function around(set: Map<string, Square>, j: Square): number {
  for (let S = j.S; S <= 4096; S *= 2) if (set.has(`${Math.floor(j.x0 / S) * S},${Math.floor(j.z0 / S) * S},${S}`)) return S;
  return 0;
}
const byPlace = (js: Square[]) => new Map(js.map((j) => [`${j.x0},${j.z0},${j.S}`, j]));

/** Exactly the ground of the world, and each stretch of road near the camera, once. */
function expectWhole(w: WorldDef, shown: Leaf[], full: Leaf[], where: string) {
  const js = squares(shown), at = byPlace(js), b = w.bounds;
  let area = 0;
  for (const j of js) {
    if (around(at, { x0: Math.floor(j.x0 / (2 * j.S)) * 2 * j.S, z0: Math.floor(j.z0 / (2 * j.S)) * 2 * j.S, S: 2 * j.S })) throw new Error(`${where}: two tiles on one spot`);
    area += Math.max(0, Math.min(j.x0 + j.S, b.x1) - Math.max(j.x0, b.x0)) * Math.max(0, Math.min(j.z0 + j.S, b.z1) - Math.max(j.z0, b.z0));
  }
  expect(at.size, where).toBe(js.length);
  expect(area, `${where}: a hole`).toBeCloseTo((b.x1 - b.x0) * (b.z1 - b.z0), 3);
  expect(new Set(road(shown)).size, where).toBe(road(shown).length);
  const near = road(full.filter((l) => l.d < (w.corridor?.range ?? 0) - 150));
  expect(near.filter((s) => !road(shown).includes(s)), `${where}: no road here`).toEqual([]);
}

/** Ride from `s0`, `perTick` tiles built every tenth of a second, until the land is in full detail (or `seconds` are up). */
function ride(w: WorldDef, s0: number, o: { speed: number; perTick: number; seconds: number; jumpAt?: number }) {
  const st = new TileStreamer<object>(w, true), pictures: Leaf[][] = [];
  let built = 0, firstAt = -1, s = s0, before: Leaf[] | undefined;
  const look = () => {
    const full = (st as unknown as { full: Leaf[] }).full;
    if (!st.ready() || st.wanted === pictures.at(-1)) return;
    expectWhole(w, st.wanted, full, `${w.id} at ${s.toFixed(0)} m, picture ${pictures.length}`);
    if (before) {
      const was = byPlace(squares(before)), asked = byPlace(squares(full));
      for (const j of squares(st.wanted)) if (!around(was, j)) expect(asked.has(`${j.x0},${j.z0},${j.S}`), 'a bigger tile again, though the camera wants smaller ones').toBe(true);
    } else firstAt = built;
    pictures.push(before = st.wanted);
  };
  for (let i = 0; i < o.seconds * 10 && st.first !== false; i++) {
    if (i === o.jumpAt) { s = (s + w.route.length / 3) % w.route.length; before = undefined; } // a cut: another place, with a first land of its own
    s = Math.min(w.route.length, s + o.speed / 10);
    const p = w.route.at(s);
    st.update({ x: p.x, y: p.y + w.eye, z: p.z }, i / 10, { routeS: s, speed: o.speed });
    for (let k = 0; k < o.perTick; k++) { const j = st.next(); if (!j) break; st.done(j.key, {}); built++; }
    look();
    if (pictures.length && st.wanted === pictures.at(-1) && i % 5 === 0) { st.refine(); look(); }
  }
  return { st, pictures, firstAt, built };
}

it('shows the whole land after a fraction of the tiles, then only ever refines it', () => {
  const w = flatWorld(), { st, pictures, firstAt } = ride(w, 100, { speed: 8, perTick: 3, seconds: 60 });
  const n = new TileStreamer(w).select({ x: 0, y: 1.5, z: -100 }, false).length;
  expect(firstAt).toBeGreaterThan(0);
  expect(firstAt).toBeLessThan(n / 2);
  expect(pictures.length).toBeGreaterThan(5);
  expect(st.first).toBe(false); // in full detail while riding
  expect(squares(pictures.at(-1)!).map((j) => j.S)).toContain(8);
});

it.each(['coast', 'belly', 'island', 'cavern'])('leaves no hole and no overlap on the way to full detail: %s', (id) => {
  const w = getWorld(id), L = w.route.length;
  for (const o of [{ speed: 25, perTick: 12, seconds: 6 }, { speed: -8, perTick: 12, seconds: 6 }, { speed: 8, perTick: 4, seconds: 15 }, { speed: 8, perTick: 25, seconds: 6, jumpAt: 25 }])
    expect(ride(w, L / 2, o).pictures.length, JSON.stringify(o)).toBeGreaterThan(0);
}, 30_000);

it('beside a stone path the first land is fine enough to meet it, also once the rider has ridden on: under a coarse wall one could see the sea', () => {
  const w = getWorld('island');
  for (const s of [500, 3146, w.route.length - 300]) for (const on of [0, 19]) {
    const st = new TileStreamer<object>(w, true), eye = (at: number) => { const p = w.route.at(at); return { x: p.x, y: p.y + w.eye, z: p.z }; };
    for (const at of [s, s + on]) st.update(eye(at), 0, { routeS: at, speed: 8 });
    const p = eye(s + on), far = (j: Square) => Math.hypot(Math.max(j.x0 - p.x, 0, p.x - j.x0 - j.S), Math.max(j.z0 - p.z, 0, p.z - j.z0 - j.S)), here = `${on} m on from ${s} m`;
    const beside = squares(st.wanted).filter((j) => far(j) < 12 && w.route.distToRect(j.x0, j.z0, j.S) < 4);
    expect(beside.length, here).toBeGreaterThan(5);
    expect(Math.max(...beside.map((j) => j.S / 32)), here).toBe(0.25);
    expect(st.wanted.flatMap(({ job: j }) => (j.kind === 'road' && j.s0 <= s + on && j.s0 + j.len > s + on ? [j.voxel] : [])), here).toEqual([w.corridor!.voxel]);
  }
});

it('is over at once for whoever waits for the full land', () => {
  const st = new TileStreamer<object>(flatWorld(), true);
  st.update({ x: 0, y: 1.5, z: 0 }, 0);
  const first = st.wanted;
  st.settle();
  expect(st.wanted.length).toBeGreaterThan(1.5 * first.length);
  expect(st.wanted).toEqual(new TileStreamer<object>(flatWorld()).select({ x: 0, y: 1.5, z: 0 }, true));
});

// ---- on screen, with tile workers in our hands
let clock = 0;
const jobs: Array<() => void> = [];
const small = () => flatWorld({ bounds: { x0: -128, x1: 128, z0: -256, z1: 64 }, corridor: { ...flatCorridor, range: 90, near: 40 } });
function onScreen(world: WorldDef) {
  const builder = new TileBuilder(world), cache = new Map<string, unknown>();
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.stubGlobal('Worker', class {
    onmessage: ((e: unknown) => void) | null = null;
    postMessage(m: { type: string; job: TileJob }) {
      if (m.type !== 'build') return;
      const k = JSON.stringify(m.job);
      jobs.push(() => { if (!cache.has(k)) cache.set(k, builder.build(m.job)); this.onmessage?.({ data: { data: cache.get(k) } }); });
    }
    terminate() {}
  });
  return new TerrainLOD(world, { workers: 4, water: { time: { value: 0 }, amp: 0 } });
}
const deliver = (n: number) => { for (let i = 0; i < n && jobs.length; i++) { clock += 20; jobs.shift()!(); } };
/** What is in the scene: each mesh's cubes, faces and size. */
const picture = (T: TerrainLOD) => T.root.children.flatMap((g) => g.children.map((o) => { const m = o as THREE.Mesh, p = m.geometry; p.computeBoundingBox(); return `${m.userData.role} ${m.userData.voxel} ${p.index!.count} ${JSON.stringify(p.boundingBox)}`; })).sort();
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); jobs.length = 0; clock = 0; });

it('puts the land on screen while no frames are drawn, and ends with the picture it always had', async () => {
  const world = small(), T = onScreen(world), cam = { x: 0, y: 1.5, z: 0 };
  clock = 1000; T.update(cam, 0); // one frame behind the menu, then none
  let tiles = 0, seen = 0;
  while (!T.root.children.length && jobs.length) { deliver(1); tiles++; }
  expect(T.root.children.length).toBeGreaterThan(0);
  expect(tiles).toBeLessThan(new TileStreamer(world).select(cam, false).length / 2);
  const first = picture(T);
  while (jobs.length) { deliver(1); clock += 100; seen++; }
  expect(seen).toBeGreaterThan(20);
  expect(picture(T)).toEqual(first); // the rest is built but waits for frames: the lobby pays for no more than this
  for (let i = 1; i < 200; i++) { clock += 16; T.update(cam, i / 60); }
  expect(T.streamer.first).toBe(false);
  const landed = picture(T);
  T.dispose();

  const U = new TerrainLOD(world, { workers: 0, water: { time: { value: 0 }, amp: 0 } });
  U.update(cam, 0);
  await U.whenReady();
  expect(landed).toEqual(picture(U));
}, 30_000);

it('hands nothing back to big tiles or bare sea while the rider rides on', () => {
  const T = onScreen(small());
  let bare = 0, frames = 0;
  for (let i = 0; i < 200; i++) {
    clock += 16;
    T.update({ x: 0, y: 1.5, z: -i * 0.2 }, i / 60, { routeS: i * 0.2, speed: 12 });
    deliver(2);
    if (i > 40) { frames++; if (!T.root.children.length) bare++; }
  }
  expect(frames).toBeGreaterThan(150);
  expect(bare).toBe(0);
  T.dispose();
}, 30_000);
