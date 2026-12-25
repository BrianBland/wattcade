import type * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { TerrainLOD } from '../world/terrainLOD';
import { flatCorridor, flatWorld } from './fixtures';

/** What three.js does with a buffer the graphics chip hasn't got: read it, send it, report back. */
const upload = (b: THREE.BufferAttribute) => { const a = b.array; b.onUploadCallback(); return a; };
/** The same bytes? (Vitest's own comparisons, toBe included, walk arrays this long for seconds.) */
const same = (a: THREE.TypedArray, b: THREE.TypedArray) => a.constructor === b.constructor && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
const world = () => flatWorld({ bounds: { x0: -16, x1: 16, z0: -48, z1: 16 }, corridor: { ...flatCorridor, range: 60, graded: { end: 40 } } });
const terrain = () => new TerrainLOD(world(), { workers: 0, water: { time: { value: 0 }, amp: 0 } });
const meshes = (T: TerrainLOD) => { const out: THREE.Mesh[] = []; T.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); }); return out; };
const buffersOf = (m: THREE.Mesh) => [...(Object.values(m.geometry.attributes) as THREE.BufferAttribute[]), m.geometry.index!];

afterEach(() => { vi.restoreAllMocks(); });

it('never reads land it has drawn: not while riding, fading, or leaving', async () => { // before the test below: it warns once a page
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const T = terrain(), drawn = new Set<THREE.Mesh>();
  let faded = 0;
  for (let i = 0; i < 60; i++) {
    T.update({ x: 0, y: 1.5, z: -i * 0.7 }, i * 0.1, { routeS: i * 0.7, speed: 7 });
    if (!i) await T.whenReady();
    faded += (T as unknown as { fading: unknown[] }).fading.length;
    for (const m of meshes(T)) if (!drawn.has(m)) { drawn.add(m); buffersOf(m).forEach(upload); }
  }
  expect(faded).toBeGreaterThan(0);
  expect(drawn.size).toBeGreaterThan(meshes(T).length);
  T.dispose();
  expect(warn).not.toHaveBeenCalled();
});

it('lets every array go once uploaded; after a lost context makes the same one again, for that frame only', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const T = terrain();
  T.update({ x: 0, y: 1.5, z: 0 }, 0);
  await T.whenReady();
  expect([...new Set(meshes(T).map((m) => m.userData.role))].sort()).toEqual(['land', 'road']);
  const buffers = meshes(T).flatMap(buffersOf);

  const waiting = buffers.map((b) => b.array);
  await Promise.resolve();
  const first = buffers.map(upload);
  expect(first.every((a, i) => a === waiting[i]), 'made once, however long it waits to be drawn').toBe(true);
  expect(warn).not.toHaveBeenCalled();

  T.streamer.tiles.clear(); // the streamer may forget tiles that are still on screen
  const again = buffers.map(upload);
  buffers.forEach((b, i) => {
    expect(first[i].length).toBe(b.count * b.itemSize);
    expect(again[i] === first[i], 'still held after the upload').toBe(false);
    expect(same(again[i], first[i])).toBe(true);
  });
  expect(warn).toHaveBeenCalledTimes(1); // whoever reads it by mistake is told

  await Promise.resolve();
  const read = buffers.map((b) => b.array); // some other reader, which never uploads
  expect(buffers.every((b, i) => b.array === read[i]), 'merged once for all the reads of a frame').toBe(true);
  await Promise.resolve();
  expect(buffers.some((b, i) => b.array === read[i]), 'kept for a reader').toBe(false);
});
