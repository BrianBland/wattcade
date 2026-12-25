import { describe, expect, it } from 'vitest';
import { fine, upsample2 } from '../render/upsample';

describe('upsample2', () => {
  it('keeps coarse samples and reproduces linear ramps exactly', () => {
    const nx = 5, ny = 4, src = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) src[j * nx + i] = 2 * i + 3 * j;
    const out = new Float32Array(fine(nx) * fine(ny)), tmp = new Float32Array(fine(nx) * ny);
    upsample2(src, nx, ny, out, tmp, true);
    for (let J = 0; J < fine(ny); J++) for (let I = 0; I < fine(nx); I++) {
      const x = I / 2, y = J / 2, interior = x >= 1 && x <= nx - 2 && y >= 1 && y <= ny - 2;
      if (I % 2 === 0 && J % 2 === 0) expect(out[J * fine(nx) + I]).toBe(src[y * nx + x]);
      if (interior) expect(out[J * fine(nx) + I]).toBeCloseTo(2 * x + 3 * y, 5);
    }
  });
});
