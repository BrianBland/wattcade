import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { makeRng } from '../../../core';
import type { WatershedSnapshot } from '../sim/sim';
import { makeTerrain } from '../sim/terrain';
import { DEFAULT_WATER, Water } from '../sim/water';
import { TerrainView } from '../render/terrainView';
import { fine, upsample2 } from '../render/upsample';
import { WaterView } from '../render/waterView';

// Land and water are rebuilt whole, 10 and 15 times a second, so their loops are written for speed. A faster version has
// to draw the same valley, bit for bit.

/** upsample2 as its comment defines it: one formula per fine sample, neighbours clamped to the grid. */
function byDefinition(src: ArrayLike<number>, nx: number, ny: number, cubic: boolean, ch: number): Float32Array {
  const FX = fine(nx), mid = new Float32Array(FX * ny * ch), out = new Float32Array(FX * fine(ny) * ch);
  const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));
  const sample = (at: (i: number) => number, I: number) => {
    const i = I >> 1;
    return I % 2 === 0 ? at(i) : cubic ? (-at(i - 1) + 9 * at(i) + 9 * at(i + 1) - at(i + 2)) / 16 : (at(i) + at(i + 1)) / 2;
  };
  for (let j = 0; j < ny; j++) for (let I = 0; I < FX; I++) for (let c = 0; c < ch; c++) mid[(j * FX + I) * ch + c] = sample((i) => src[(j * nx + clamp(i, nx)) * ch + c], I);
  for (let J = 0; J < fine(ny); J++) for (let I = 0; I < FX; I++) for (let c = 0; c < ch; c++) out[(J * FX + I) * ch + c] = sample((j) => mid[(clamp(j, ny) * FX + I) * ch + c], J);
  return out;
}

it('upsample2 gives the bits of its definition at any size, with any channels', () => {
  const rng = makeRng(5), value = () => (rng() < 0.1 ? -0 : (rng() - 0.5) * 10 ** (rng() * 12 - 6));
  for (const nx of [1, 2, 3, 4, 7, 12]) for (const ny of [1, 2, 3, 5, 8]) for (const ch of [1, 2, 4]) for (const cubic of [true, false]) {
    const plain = Array.from({ length: nx * ny * ch }, value);
    for (const src of [plain, Float32Array.from(plain)]) {
      const out = new Float32Array(fine(nx) * fine(ny) * ch);
      upsample2(src, nx, ny, out, new Float32Array(fine(nx) * ny * ch), cubic, ch);
      expect(out, `${nx}×${ny}×${ch} ${cubic ? 'cubic' : 'linear'}`).toEqual(byDefinition(src, nx, ny, cubic, ch));
    }
  }
});

it('upsample2 calls nothing per value: a closure and a clamp for each made the whole rebuild three times slower', () => {
  const calls = [vi.spyOn(Math, 'max'), vi.spyOn(Math, 'min')];
  try {
    upsample2(new Float32Array(400).fill(1), 20, 20, new Float32Array(39 * 39), new Float32Array(39 * 20));
    expect(calls.map((c) => c.mock.calls.length)).toEqual([0, 0]);
  } finally { for (const c of calls) c.mockRestore(); }
});

it('draws an eroding valley exactly like the plain version it replaced', () => {
  const nx = 40, ny = 52, water = new Water(makeTerrain(7, nx, ny), makeRng(7)), { h, h0, hard } = water.t;
  const mat = Uint8Array.from(h, (_, k) => (k % 97 < 3 ? 1 + (k % 3) : 0)); // some lava, scorched ground and debris
  const snap = { nx, ny, h, h0, hard, w: water.w, mat, events: [{ kind: 'volcano', state: 'done', age: 12 }], px: water.x, py: water.y, pvx: water.vx, pvy: water.vy, pvol: water.vol };
  const wx = (j: number) => j - ny / 2, wz = (i: number) => i - nx / 2;
  const land = new TerrainView(nx, ny, wx, wz), river = new WaterView(nx, ny, wx, wz, new THREE.Vector3(1, 2, 1));
  for (let i = 0; i < 600; i++) {
    water.step(1 / 30, { flow: 60, dropVol: 0.5, speed: 4, sourceX: 20, spread: 4, erodeMul: 3 }, DEFAULT_WATER);
    if (i % 3) continue;
    const s = { ...snap, n: water.n } as unknown as WatershedSnapshot;
    river.absorb(s); land.update(s, river.depth); river.update(land.fh);
  }
  expect(h.filter((z, k) => h0[k] - z > 0.15).length).toBeGreaterThan(50);
  const hash = createHash('sha256'), maps = land as unknown as Record<'colTex' | 'norTex' | 'rockTex' | 'hTex', THREE.DataTexture>;
  for (const m of [land.mesh, land.skirt, river.mesh]) for (const a of Object.values(m.geometry.attributes)) hash.update(new Uint8Array((a.array as Float32Array).buffer));
  for (const t of [maps.colTex, maps.norTex, maps.rockTex, maps.hTex]) hash.update(t.image.data as Uint8Array);
  expect(hash.digest('hex').slice(0, 16)).toBe('f3087e08f1ff7a60');   // recorded at c0511bee; changing the look on purpose means a new one
});
