import { describe, expect, it } from 'vitest';
import { greedyRects, meshChunkGreedy } from '../voxel/greedy';
import { VoxelGrid } from '../voxel/grid';
import { mergeMeshData, transferables } from '../voxel/merge';
import type { MeshData } from '../voxel/mesh';
import { hash2 } from '../voxel/noise';
import { rectMesh } from '../voxel/rects';
import { TileBuilder } from '../world/tileBuild';
import { flatWorld, PAL } from './fixtures';

const held = (m: MeshData) => transferables(m).reduce((n, b) => n + b.byteLength, 0);

describe('tiles are held as rectangles', () => {
  const g = new VoxelGrid(0.3, [7, -2, 11.5]);
  for (let x = -20; x < 40; x++) for (let z = -3; z < 40; z++) {
    const h = Math.floor(hash2(x >> 2, z >> 2, 1) * 6 + hash2(x, z, 2) * 1.5);
    for (let y = -2; y <= h; y++) g.set(x, y, z, hash2(x >> 3, z >> 3, 3) < 0.5 ? PAL.idx.grass : PAL.idx.rock);
  }
  const keys = [...g.chunks.keys()];
  const opts = { palette: PAL.linear, sunVis: (x: number, y: number, z: number) => hash2(Math.floor(x), Math.floor(z), Math.floor(y)) };

  it('writes out exactly the vertices of the mesher', () => {
    const plain = mergeMeshData(keys.map((k) => meshChunkGreedy(g, k, opts)))!, m = mergeMeshData([rectMesh(greedyRects(g, keys, opts))])!;
    expect(plain.faces).toBeGreaterThan(1000);
    expect(m.faces).toBe(plain.faces);
    expect(m.positions).toEqual(plain.positions); expect(m.colors).toEqual(plain.colors); expect(m.sunVis).toEqual(plain.sunVis);
    expect([...m.indices]).toEqual([...plain.indices]);
    // bytes in fours, read by the shader as value / 127
    expect(m.normals).toBeInstanceOf(Int8Array);
    expect([...m.normals].filter((_, i) => i % 4 < 3).map((v) => v / 127)).toEqual([...plain.normals]);
  });

  it('merges with a mesh that already has its vertices', () => {
    const half = keys.length >> 1, rest = keys.slice(half).map((k) => meshChunkGreedy(g, k, opts));
    const m = mergeMeshData([rectMesh(greedyRects(g, keys.slice(0, half), opts)), ...rest])!, plain = mergeMeshData(keys.map((k) => meshChunkGreedy(g, k, opts)))!;
    expect(m.faces).toBe(plain.faces);
    for (const k of ['positions', 'normals', 'colors', 'sunVis', 'indices'] as const) expect(m[k], k).toEqual(plain[k]);
  });

  it('uses 16-bit indices only while every vertex fits', () => {
    const one = rectMesh(greedyRects(g, keys, opts)), many = Array.from({ length: Math.ceil(16384 / one.faces) }, () => one);
    expect(mergeMeshData([one])!.indices).toBeInstanceOf(Uint16Array);
    const big = mergeMeshData(many)!;
    expect(big.indices).toBeInstanceOf(Uint32Array);
    expect([...big.indices].reduce((a, b) => Math.max(a, b), 0)).toBe(big.faces * 4 - 1);
  });

  it('holds a built tile in a tenth of the bytes of its vertices', () => {
    const parts = new TileBuilder(flatWorld()).build({ kind: 'tile', x0: 0, z0: -32, S: 32 }).parts;
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) expect(held(p.mesh)).toBeLessThan(held(mergeMeshData([p.mesh])!) / 10 + 100); // + its few colours
  });
});
