import { expect, it, vi } from 'vitest';
import { makeRng } from '../../../core';
import { SEA } from '../sim/terrain';
import { relief } from '../render/terrainView';
import { fine, upsample2 } from '../render/upsample';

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

it('relief gives the bits of its definition, up to every edge', () => {
  const rng = makeRng(6), ring = [1.5, 4].flatMap((r) => Array.from({ length: 8 }, (_, a) => [Math.round(Math.cos(a * Math.PI / 4) * r), Math.round(Math.sin(a * Math.PI / 4) * r)] as const));
  for (const [nx, ny] of [[1, 1], [3, 9], [8, 8], [9, 9], [10, 13], [30, 22]] as const) {
    const h = Float32Array.from({ length: nx * ny }, () => (rng() - 0.2) * 40), out = new Float32Array(nx * ny); // some of it under the sea
    const at = (i: number, j: number) => Math.max(SEA, h[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))]);
    relief(h, nx, ny, out);
    expect(out, `${nx}×${ny}`).toEqual(Float32Array.from(h, (_, k) => {
      const i = k % nx, j = Math.floor(k / nx); let around = 0;
      for (const [di, dj] of ring) around += at(i + di, j + dj) / 16;
      return (around - at(i, j)) * 0.11;
    }));
  }
});
