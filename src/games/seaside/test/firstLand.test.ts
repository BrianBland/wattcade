// The first land after "Continue" (and after a change of world): the whole view in big tiles, then all of it in full detail.
// What is on screen is always one or the other, whole, and full detail comes when it always did.
import type * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { WorldDef } from '../world/def';
import { makeRng } from '../../../core';
import { TileStreamer, type Leaf } from '../world/streaming';
import { TerrainLOD } from '../world/terrainLOD';
import { TileBuilder, type TileJob } from '../world/tileBuild';
import { getWorld } from '../world/worlds';
import { flatCorridor, flatWorld } from './fixtures';

type Square = { x0: number; z0: number; S: number };
const squares = (ls: Leaf[]) => ls.flatMap((l) => (l.job.kind === 'tile' ? [l.job as Square] : []));
const road = (ls: Leaf[]) => ls.flatMap((l) => (l.job.kind === 'road' ? [l.job.s0] : []));

/** Exactly the ground of the world, and each stretch of road in view (`full`: all there is to see), once. */
function expectWhole(w: WorldDef, shown: Leaf[], full: Leaf[], where: string) {
  const js = squares(shown), at = new Set(js.map((j) => `${j.x0},${j.z0},${j.S}`)), b = w.bounds;
  let area = 0;
  for (const j of js) {
    for (let S = 2 * j.S; S <= 4096; S *= 2) if (at.has(`${Math.floor(j.x0 / S) * S},${Math.floor(j.z0 / S) * S},${S}`)) throw new Error(`${where}: two tiles on one spot`);
    area += Math.max(0, Math.min(j.x0 + j.S, b.x1) - Math.max(j.x0, b.x0)) * Math.max(0, Math.min(j.z0 + j.S, b.z1) - Math.max(j.z0, b.z0));
  }
  expect(at.size, where).toBe(js.length);
  expect(area, `${where}: a hole`).toBeCloseTo((b.x1 - b.x0) * (b.z1 - b.z0), 3);
  const roads = new Set(road(shown));
  expect(roads.size, where).toBe(road(shown).length);
  expect(road(full.filter((l) => l.d < (w.corridor?.range ?? 0) - 150)).filter((s) => !roads.has(s)), `${where}: no road here`).toEqual([]);
}

/**
 * The same ride with the first land and without: every tenth of a second the workers finish as many tiles for either as they
 * have time for (`rate`). The rider goes `speed(i)` m/s from `s0`, or is suddenly somewhere else (`jump`).
 */
function ride(w: WorldDef, s0: number, o: { speed(i: number): number; jump?(i: number): number | null; rate(i: number): number; seconds: number }) {
  const st = new TileStreamer<object>(w, true), was = new TileStreamer<object>(w), L = w.route.length;
  const r = { st, /** the tick of the first land, of full detail, and of full detail without a first land (-1: not in time) */ land: -1, full: -1, wasFull: -1,
    /** the tiles of the first land, and how many had been built when it was there */ first: [] as Leaf[], built: 0 };
  let s = s0, built = 0;
  for (let i = 0; i < o.seconds * 10 && (r.full < 0 || r.wasFull < 0); i++) {
    s = o.jump?.(i) ?? Math.min(L, Math.max(0, s + o.speed(i) / 10));
    const p = w.route.at(s), cam = { x: p.x, y: p.y + w.eye, z: p.z }, at = { routeS: s, speed: o.speed(i) }, where = `${w.id}, ${s.toFixed(0)} m, tick ${i}`;
    was.update(cam, i / 10, at);
    if (r.wasFull < 0 && was.ready()) r.wasFull = i;
    for (let k = 0; k < o.rate(i); k++) { const j = was.next(); if (!j) break; was.done(j.key, {}); }
    if (r.full >= 0) continue;
    st.update(cam, i / 10, at);
    // the full set, tile for tile what it always was, from the moment it is all there; until then the first land, the same all along
    expect(st.full.map((l) => l.key), where).toEqual(was.wanted.map((l) => l.key));
    const all = st.full.every((l) => st.get(l.key));
    expect(st.wanted === st.full, where).toBe(all);
    if (!i) { r.first = st.wanted; expectWhole(w, st.wanted, st.full, `${where}, first land`); expect(st.wanted.length, where).toBeLessThan(st.full.length * 0.7); }
    if (!all) expect(st.wanted, where).toBe(r.first);
    if (st.ready() && r.land < 0) { r.land = i; r.built = built; }
    if (all) { r.full = i; expectWhole(w, st.full, st.full, where); st.settle(); }
    for (let k = 0; k < o.rate(i); k++) { const j = st.next(); if (!j) break; st.done(j.key, {}); built++; }
  }
  return r;
}

it('shows the whole land after a fraction of the tiles, then all of it in full detail', () => {
  const r = ride(flatWorld(), 100, { speed: () => 8, rate: () => 3, seconds: 60 });
  expect(r.land).toBeGreaterThan(0);
  expect(r.land).toBeLessThan(r.wasFull / 2);
  expect(r.st.first).toBe(false);
  expect(squares(r.st.wanted).map((j) => j.S)).toContain(8);
});

it.each(['coast', 'belly', 'island', 'cavern'])('random rides: the first land comes after its own tiles, and full detail waits for no more than those: %s', (id) => {
  const w = getWorld(id), L = w.route.length, wrong: string[] = [];
  let full = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const rng = makeRng(seed * 7919), pace = 2 + rng() * 12, turn = 10 + Math.floor(rng() * 60), stop = rng() < 0.3, rate = 2 + Math.floor(rng() ** 2 * 30), jumpAt = rng() < 0.4 ? 5 + Math.floor(rng() * 40) : -1, to = rng() * L;
    const r = ride(w, rng() * L, { seconds: 25, rate: () => rate, speed: (i) => (i < turn ? pace : stop ? 0 : seed % 3 ? pace : -pace), jump: (i) => (i === jumpAt ? to : null) });
    const own = Math.ceil(r.first.length / rate), who = `seed ${seed}: ${pace.toFixed(0)} m/s, ${rate * 10} tiles/s`;
    if (r.land < 0 ? own < 250 : r.land > own + 1) wrong.push(`${who}: the first land came at ${r.land}, its tiles take ${own}`);
    // (and a second for what came into view meanwhile)
    const late = r.wasFull + own + 10;
    if (r.wasFull >= 0) { full++; if (r.full < 0 ? late < 250 : r.full > late) wrong.push(`${who}: full detail at ${r.full}, not ${r.wasFull} + ${own}`); }
  }
  expect(wrong).toEqual([]);
  expect(full).toBeGreaterThan(5);
}, 60_000);

it('shows the full land also when a big tile never comes', () => {
  const st = new TileStreamer<object>(flatWorld(), true), cam = { x: 0, y: 1.5, z: -100 };
  st.update(cam, 0);
  const lost = st.next()!.key; // its worker never answers
  for (let j; (j = st.next()); ) st.done(j.key, {});
  expect(st.ready()).toBe(false);
  st.update(cam, 0.1);
  expect(st.full.map((l) => l.key)).not.toContain(lost);
  expect(st.wanted).toBe(st.full);
  expect(st.ready()).toBe(true);
});

it('beside a stone path the first land is fine enough to meet it, also once the rider has ridden on: under a coarse wall one could see the sea', () => {
  const w = getWorld('island');
  for (const s of [500, 3146, w.route.length - 300]) for (const on of [0, 20, 60, 90]) {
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

it('never shows bare sea again while the rider rides on', () => {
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
