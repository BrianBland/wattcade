import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TerrainLOD } from '../world/terrainLOD';
import { flatCorridor, flatWorld } from './fixtures';

/** What three.js does with a buffer the graphics chip hasn't got: read it, send it, report back. */
const upload = (b: THREE.BufferAttribute) => { const a = b.array; b.onUploadCallback(); return a; };
/** The same bytes? (Vitest's own comparisons, toBe included, walk arrays this long for seconds.) */
const same = (a: THREE.TypedArray, b: THREE.TypedArray) => a.constructor === b.constructor && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

describe('terrain on screen', () => {
  it('lets every array go once uploaded, and makes the same one again when the context was lost', async () => {
    const world = flatWorld({ bounds: { x0: -16, x1: 16, z0: -48, z1: 16 }, corridor: { ...flatCorridor, range: 60, graded: { end: 40 } } });
    const T = new TerrainLOD(world, { workers: 0, water: { time: { value: 0 }, amp: 0 } });
    T.update({ x: 0, y: 1.5, z: 0 }, 0);
    await T.whenReady();
    const roles = new Set<string>(), buffers: THREE.BufferAttribute[] = [];
    T.root.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g) { roles.add(o.userData.role); buffers.push(...(Object.values(g.attributes) as THREE.BufferAttribute[]), g.index!); }
    });
    expect([...roles].sort()).toEqual(['land', 'road']);

    const waiting = buffers.map((b) => b.array), first = buffers.map(upload);
    expect(first.every((a, i) => a === waiting[i]), 'made once, however long it waits to be drawn').toBe(true);
    T.streamer.tiles.clear(); // the streamer may forget tiles that are still on screen
    const again = buffers.map(upload), third = buffers.map(upload);
    buffers.forEach((b, i) => {
      expect(first[i].length).toBe(b.count * b.itemSize);
      expect(again[i] === first[i], 'still held after the upload').toBe(false);
      expect(same(again[i], first[i]) && same(third[i], first[i])).toBe(true);
    });
  });
});
